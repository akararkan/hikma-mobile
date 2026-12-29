/* =========================================================
   Notification use cases — the inbox rules that used to live
   inside NotificationsScreen, as plain React-free functions.
   The FIRST parameter is the gateway contract.

     loadInbox            filtered page + exact badge + per-category dots
     markNotificationRead owner-scoped read; a 404 means "gone"
     markAllRead / markCategoryRead   bulk writes → updated rows
     upsertLive           SSE row → upsert BY ID, float to top
     applyReadEvent / applyDeletedEvent   cross-tab sync from the stream
     tallyUnread          local tally (display only — the badge is SET
                          from the server counter, never summed here)
     loadMentionsPage     keyset paging over "mentioned me"

   Server truths baked in: filters compose (category wins over type);
   the inbox scan window is 200 rows, so an EMPTY next page is "the
   end", never an error; a coalesced re-delivery keeps the SAME id and
   comes back unread — upsert, never append.
   ========================================================= */
import { isNotFound } from '@/shared/api/errors.js'
import type {
  MentionRow, MentionsGateway, NotificationCategory, NotificationDeletedEvent, NotificationItem,
  NotificationListOptions, NotificationLiveItem, NotificationReadEvent, NotificationsGateway,
} from '../types'

/** The server's category set — one unread-count request each. */
export const NOTIFICATION_CATEGORIES: NotificationCategory[] = ['MENTIONS', 'POSTS', 'QNA', 'RESEARCH', 'CHAT', 'SOCIAL', 'SYSTEM']

export interface InboxSnapshot {
  items: NotificationItem[]
  hasMore: boolean
  /** Approximate (scan-window) match count. */
  total: number
  /** Exact O(1) badge counter from the server. */
  unreadCount: number
  /** Per-category unread dots (0 when a count request failed). */
  categoryCounts: Record<string, number>
}

/** One inbox view: the filtered first page, the exact badge and the category dots. */
export async function loadInbox(
  gw: NotificationsGateway,
  filters: NotificationListOptions = {},
  opts: { withCategoryCounts?: boolean } = {},
): Promise<InboxSnapshot> {
  const [page, unreadCount, categoryCounts] = await Promise.all([
    gw.list({ size: 30, ...filters }),
    gw.unreadCount(),
    opts.withCategoryCounts === false ? Promise.resolve({} as Record<string, number>) : loadCategoryCounts(gw),
  ])
  return { items: page.items, hasMore: page.hasMore, total: page.total, unreadCount, categoryCounts }
}

/** Per-category unread counts; a failed request reads as 0 (the dots are decoration). */
export async function loadCategoryCounts(gw: NotificationsGateway): Promise<Record<string, number>> {
  const pairs = await Promise.all(NOTIFICATION_CATEGORIES.map(async c => {
    try { return [c, await gw.unreadCount(c)] as const } catch { return [c, 0] as const }
  }))
  return Object.fromEntries(pairs)
}

/** Next inbox page. An empty page past the scan window is the end, not an error. */
export async function loadMoreInbox(
  gw: NotificationsGateway,
  filters: NotificationListOptions,
  nextPage: number,
): Promise<{ items: NotificationItem[]; hasMore: boolean }> {
  const page = await gw.list({ size: 30, ...filters, page: nextPage })
  return { items: page.items, hasMore: page.hasMore && page.items.length > 0 }
}

/* ---------- pure row transitions ---------- */

export const tallyUnread = (rows: NotificationItem[]): number => rows.reduce((n, r) => n + (r.unread ? 1 : 0), 0)

export const withRead = (rows: NotificationItem[], ids?: string[]): NotificationItem[] => {
  const set = ids ? new Set(ids) : null
  return rows.map(r => (r.unread && (!set || set.has(r.id)) ? { ...r, unread: false, readAt: r.readAt ?? new Date().toISOString() } : r))
}

/** Upsert a live row BY ID and float it to the top (coalesced bumps reuse the id).
 *  A coalesced payload omits title/actor/createdAt, so it is merged over the
 *  existing row instead of replacing it. */
export function upsertLive(rows: NotificationItem[], live: NotificationLiveItem): NotificationItem[] {
  const existing = rows.find(r => r.id === live.id)
  const { coalesced, groupKey: _groupKey, ...row } = live
  const next: NotificationItem = existing && coalesced
    ? { ...existing, ...Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== null && v !== '')), unread: true }
    : { ...existing, ...row, unread: true }
  return [next, ...rows.filter(r => r.id !== live.id)]
}

/** `read` frame: specific ids, or everything when `allRead`. */
export function applyReadEvent(rows: NotificationItem[], e: NotificationReadEvent): NotificationItem[] {
  return e.allRead ? withRead(rows) : withRead(rows, e.ids ?? [])
}

/** `deleted` frame: ids to drop; `allRead` with empty ids means "drop every read row". */
export function applyDeletedEvent(rows: NotificationItem[], e: NotificationDeletedEvent): NotificationItem[] {
  if (e.allRead && !(e.ids?.length)) return rows.filter(r => r.unread)
  const gone = new Set(e.ids ?? [])
  return rows.filter(r => !gone.has(r.id))
}

/* ---------- writes ---------- */

export type MarkReadOutcome = 'read' | 'already-read' | 'gone'

/** Mark one row read. 404 = unknown id OR someone else's row: the row is gone
 *  and the caller should drop it quietly. Any other failure is rethrown so the
 *  caller can roll back its optimistic flip. */
export async function markNotificationRead(gw: NotificationsGateway, row: Pick<NotificationItem, 'id' | 'unread'>): Promise<MarkReadOutcome> {
  if (!row.unread) return 'already-read'
  try {
    await gw.markRead(row.id)
    return 'read'
  } catch (e) {
    if (isNotFound(e)) return 'gone'
    throw e
  }
}

/** Mark many rows read in one call (<= 200 distinct ids, deduped before capping). */
export async function markManyRead(gw: NotificationsGateway, ids: string[]): Promise<number> {
  const distinct = [...new Set(ids)]
  return distinct.length ? gw.markReadBulk(distinct) : 0
}

export async function markAllRead(gw: NotificationsGateway, rows: NotificationItem[]): Promise<{ rows: NotificationItem[]; unreadCount: number }> {
  await gw.markAllRead()
  return { rows: withRead(rows), unreadCount: 0 }
}

export async function markCategoryRead(
  gw: NotificationsGateway,
  rows: NotificationItem[],
  category: NotificationCategory,
): Promise<{ rows: NotificationItem[]; updated: number }> {
  const updated = await gw.markCategoryRead(category)
  return { rows: rows.map(r => (r.category === category && r.unread ? { ...r, unread: false } : r)), updated }
}

/* ---------- mentions ---------- */

export interface MentionsPage { items: MentionRow[]; nextCursor: string | null }

/** "Mentioned me" is keyset-paged: the last row's `mentionedAt` is the cursor
 *  for the strictly-older page. A short page is the end. */
export async function loadMentionsPage(gw: MentionsGateway, cursor?: string | null, limit = 20): Promise<MentionsPage> {
  const items = await gw.me({ limit, cursor: cursor ?? undefined })
  const last = items.at(-1)
  return { items, nextCursor: items.length >= limit && last?.mentionedAt ? last.mentionedAt : null }
}
