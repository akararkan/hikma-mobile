/* =========================================================
   Inbox v2 model (brief §6; contract §2.1) — pure.

   The server sends `NotificationItem` with NULLS OMITTED (a missing key is null), localized `text`, up to 3 `actors`
   (newest first), `actorCount`, `seen`/`isRead`, `route`, `thumbnailUrl`, `actionable`. This file turns that into one
   stable client shape, merges pages, keeps a row in its section until the next refresh (so a tap never reshuffles the
   list under the finger), counts "new notifications" that arrived over SSE, and (de)serialises the offline cache.
   ========================================================= */
import type { InboxFilter } from './catalogue.ts'

export interface InboxActor { id: string; username: string; name: string; image: string | null }
export type ActionKind = 'FOLLOW_BACK' | 'ACCEPT_DECLINE'
export interface InboxItem {
  id: string
  type: string
  typeKey: string
  text: string
  actors: InboxActor[]
  actorCount: number
  seen: boolean
  unread: boolean
  /** Unread when it was FETCHED: the section it lives in until the next refresh. */
  wasUnread: boolean
  createdAt: number
  route: string | null
  deepLink: string | null
  targetType: string | null
  targetId: string | null
  thumbnailUrl: string | null
  actionable: { kind: ActionKind; targetUserId: string } | null
}
export interface InboxPage { items: InboxItem[]; nextCursor: string | null; unseen: number; unread: number }

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

export function normalizeItem(w: any): InboxItem | null {
  const id = str(w?.id)
  if (!id) return null
  const actorsWire: any[] = Array.isArray(w.actors) ? w.actors : []
  let actors: InboxActor[] = actorsWire.filter(a => a && (a.id || a.username)).slice(0, 3).map(a => ({
    id: String(a.id ?? ''), username: String(a.username ?? ''), name: String(a.fullName || a.username || ''), image: str(a.profileImage),
  }))
  if (!actors.length && (w.actorId || w.actorUsername)) {
    actors = [{ id: String(w.actorId ?? ''), username: String(w.actorUsername ?? ''), name: String(w.actorFullName || w.actorUsername || ''), image: str(w.actorProfileImage) }]
  }
  const kind = w.actionable?.kind
  const target = str(w.actionable?.targetUserId)
  const unread = w.isRead === false || (w.isRead === undefined && !w.readAt)
  const created = Date.parse(String(w.createdAt ?? ''))
  return {
    id,
    type: String(w.type ?? ''),
    typeKey: str(w.typeKey) ?? 'other',
    text: str(w.text) ?? str(w.body) ?? str(w.title) ?? '',
    actors,
    actorCount: Math.max(Number(w.actorCount ?? w.aggregateCount ?? 1) || 1, actors.length, 1),
    seen: w.seen === true,
    unread,
    wasUnread: unread,
    createdAt: Number.isFinite(created) ? created : 0,
    route: str(w.route),
    deepLink: str(w.deepLink),
    targetType: str(w.targetType),
    targetId: str(w.targetId),
    thumbnailUrl: str(w.thumbnailUrl),
    actionable: (kind === 'FOLLOW_BACK' || kind === 'ACCEPT_DECLINE') && target ? { kind, targetUserId: target } : null,
  }
}

export function normalizePage(w: any): InboxPage {
  const items = (Array.isArray(w?.items) ? w.items : []).map(normalizeItem).filter((x: InboxItem | null): x is InboxItem => !!x)
  return { items, nextCursor: str(w?.nextCursor), unseen: Math.max(0, Number(w?.unseen) || 0), unread: Math.max(0, Number(w?.unread) || 0) }
}

/** Append a page; a row already present keeps its FIRST position (a duplicate at a page seam never doubles). */
export function appendPage(current: readonly InboxItem[], incoming: readonly InboxItem[]): InboxItem[] {
  const seen = new Set(current.map(i => i.id))
  return [...current, ...incoming.filter(i => !seen.has(i.id))]
}

export function markRead(items: readonly InboxItem[], ids: ReadonlySet<string> | 'all'): InboxItem[] {
  return items.map(i => ((ids === 'all' || ids.has(i.id)) && i.unread ? { ...i, unread: false } : i))
}
export function markSeenLocal(items: readonly InboxItem[], ids: ReadonlySet<string>): InboxItem[] {
  return items.map(i => (ids.has(i.id) && !i.seen ? { ...i, seen: true } : i))
}
export const removeIds = (items: readonly InboxItem[], ids: ReadonlySet<string>): InboxItem[] => items.filter(i => !ids.has(i.id))

/** "New notifications" pill: ids that arrived over SSE and are not in the list yet. Never inserts into the list. */
export function notePending(pending: ReadonlySet<string>, id: string | null | undefined, known: ReadonlySet<string>): Set<string> {
  const next = new Set(pending)
  if (id && !known.has(id)) next.add(id)
  return next
}

/** A row keeps the section it had when fetched (`wasUnread`), so reading it does not move it. */
export function sectionRows(items: readonly InboxItem[]) {
  return items.map(i => ({ id: i.id, type: i.typeKey, updatedAt: i.createdAt, unread: i.wasUnread, item: i }))
}

export const filterParam = (f: InboxFilter): string => f.toUpperCase()

/* ---- offline cache (first page per filter) ---- */
export interface InboxCache { at: number; items: InboxItem[]; nextCursor: string | null; unseen: number; unread: number }
export const serializeCache = (p: InboxPage, now: number): string => JSON.stringify({ at: now, ...p } satisfies InboxCache)
export function parseCache(raw: unknown): InboxCache | null {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!o || typeof o !== 'object' || !Array.isArray((o as any).items)) return null
    const items = (o as any).items.map((i: any) => normalizeItem({ ...i, isRead: !i.unread, createdAt: new Date(Number(i.createdAt) || 0).toISOString(), actors: (i.actors || []).map((a: any) => ({ id: a.id, username: a.username, fullName: a.name, profileImage: a.image })), actorCount: i.actorCount, seen: i.seen }))
      .filter((x: InboxItem | null): x is InboxItem => !!x)
    return { at: Number((o as any).at) || 0, items, nextCursor: str((o as any).nextCursor), unseen: Number((o as any).unseen) || 0, unread: Number((o as any).unread) || 0 }
  } catch { return null }
}
