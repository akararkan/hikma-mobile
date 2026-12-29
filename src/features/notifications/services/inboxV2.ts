/* =========================================================
   Inbox v2 client (contract §2 + §3.4):

     GET    /api/v1/notifications/inbox?cursor&limit&filter     cursor page
     GET    /api/v1/notifications/unread-count                  {unseen, unread}
     POST   /api/v1/notifications/seen | read | read-all        idempotent
     POST   /api/v1/notifications/{id}/opened                   read + dismiss elsewhere
     DELETE /api/v1/notifications/{id}
     POST   /api/v1/notification-settings/muted-actors          mute a person

   An older server (404 / FEATURE_DISABLED) throws InboxUnsupported so the entry screen falls back to the legacy inbox.
   Mock mode serves an in-memory inbox whose sentence text goes through the SAME plural-aware builders as the server's.
   ========================================================= */
import i18n from 'i18next'
import { http, isNotFound } from '@/shared/api'
import { mockEnabled } from '@/shared/api/mockFlag.js'
import { storage } from '@/shared/storage/storage'
import { filterOf, type InboxFilter } from '../lib/catalogue'
import { filterParam, normalizeItem, normalizePage, parseCache, serializeCache, type InboxCache, type InboxItem, type InboxPage } from '../lib/inboxModel'
import { notificationLine } from '../lib/text'
import { notificationPrefs } from './notificationPrefs'

export class InboxUnsupported extends Error { constructor() { super('INBOX_V2_UNSUPPORTED') } }

export const PAGE_SIZE = 20

/* ---------------- offline cache (first page per filter) ---------------- */
const cacheKey = (f: InboxFilter) => `ika_inbox_v2:${f}`
export const readInboxCache = (f: InboxFilter): InboxCache | null => { try { return parseCache(storage.getItem(cacheKey(f))) } catch { return null } }
export const writeInboxCache = (f: InboxFilter, p: InboxPage) => { try { storage.setItem(cacheKey(f), serializeCache(p, Date.now())) } catch { /* best effort */ } }

/* ---------------- mock ---------------- */
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const NAMES = ['Aryan Hamad', 'Dilan Rahman', 'Hawre Salih', 'Sara Ali', 'Kawa Omar', 'Lana Faris', 'Rebin Ahmed', 'Shilan Karim', 'Awat Jalal']
type MockRow = { id: string; type: string; typeKey: string; names: string[]; count: number; ago: number; unread: boolean; seen: boolean; route: string | null; actionable?: InboxItem['actionable'] }
let mockRows: MockRow[] | null = null
const seedMock = (): MockRow[] => [
  { id: 'm1', type: 'NEW_FOLLOWER', typeKey: 'social.follow', names: NAMES.slice(0, 3), count: 9, ago: 6 * MIN, unread: true, seen: false, route: '/users/me/followers' },
  { id: 'm2', type: 'POST_REACTED', typeKey: 'social.like', names: NAMES.slice(1, 4), count: 7, ago: 25 * MIN, unread: true, seen: false, route: '/posts/p-9' },
  { id: 'm3', type: 'FOLLOW_REQUEST', typeKey: 'social.follow_request', names: [NAMES[3]], count: 1, ago: 50 * MIN, unread: true, seen: false, route: '/follow-requests', actionable: { kind: 'ACCEPT_DECLINE', targetUserId: 'u-sara' } },
  { id: 'm4', type: 'POST_COMMENTED', typeKey: 'social.comment', names: [NAMES[4], NAMES[5]], count: 2, ago: 3 * HOUR, unread: false, seen: true, route: '/posts/p-9?comment=c1' },
  { id: 'm5', type: 'NEW_FOLLOWER', typeKey: 'social.follow', names: [NAMES[6]], count: 1, ago: 4 * HOUR, unread: false, seen: true, route: '/users/u-rebin', actionable: { kind: 'FOLLOW_BACK', targetUserId: 'u-rebin' } },
  { id: 'm6', type: 'SHARE_RECEIVED', typeKey: 'share.received', names: [NAMES[7]], count: 1, ago: 5 * HOUR, unread: false, seen: true, route: '/chat/c-dm-karwan' },
  { id: 'm7', type: 'CONTENT_PUBLISHED', typeKey: 'content.published', names: [], count: 1, ago: 20 * HOUR, unread: false, seen: true, route: '/reels/r-1' },
  { id: 'm8', type: 'POST_COMMENT_REPLIED', typeKey: 'social.reply', names: [NAMES[8]], count: 1, ago: 2 * DAY, unread: false, seen: true, route: '/posts/p-9?comment=c2' },
  { id: 'm9', type: 'CONTENT_REVIEW', typeKey: 'content.review', names: [], count: 1, ago: 3 * DAY, unread: false, seen: true, route: '/create/uploads/j1' },
  { id: 'm10', type: 'SECURITY_LOGIN', typeKey: 'security.login', names: [], count: 1, ago: 5 * DAY, unread: false, seen: true, route: '/settings/security' },
  { id: 'm11', type: 'POST_REACTED', typeKey: 'social.like', names: NAMES.slice(0, 2), count: 2, ago: 9 * DAY, unread: false, seen: true, route: '/posts/p-8' },
  { id: 'm12', type: 'USER_MENTIONED', typeKey: 'social.mention', names: [NAMES[1]], count: 1, ago: 12 * DAY, unread: false, seen: true, route: '/posts/p-7' },
]
const rows = (): MockRow[] => (mockRows ??= seedMock())
function mockItem(r: MockRow): InboxItem {
  const t = i18n.t.bind(i18n) as unknown as (k: string, o?: Record<string, unknown>) => string
  const lang = String(i18n.language || 'en')
  return normalizeItem({
    id: r.id, type: r.type, typeKey: r.typeKey, text: notificationLine(t, lang, r.typeKey, r.names, r.count),
    actors: r.names.slice(0, 3).map((n, i) => ({ id: `u-${r.id}-${i}`, username: n.split(' ')[0].toLowerCase(), fullName: n })),
    actorCount: r.count, seen: r.seen, isRead: !r.unread, createdAt: new Date(Date.now() - r.ago).toISOString(), route: r.route ?? undefined,
    actionable: r.actionable ?? undefined,
  })!
}
function mockPage(filter: InboxFilter, cursor: string | null, limit: number): InboxPage {
  const all = rows().filter(r => filter === 'all' || filterOf(r.typeKey) === filter)
  const start = Number(cursor) || 0
  const slice = all.slice(start, start + limit)
  return {
    items: slice.map(mockItem), nextCursor: start + limit < all.length ? String(start + limit) : null,
    unseen: rows().filter(r => !r.seen).length, unread: rows().filter(r => r.unread).length,
  }
}

/* ---------------- API ---------------- */
export async function fetchInbox(p: { filter: InboxFilter; cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<InboxPage> {
  const limit = p.limit ?? PAGE_SIZE
  if (mockEnabled()) return mockPage(p.filter, p.cursor ?? null, limit)
  try {
    return normalizePage(await http.get('/api/v1/notifications/inbox', { cursor: p.cursor || undefined, limit, filter: filterParam(p.filter) }, { signal: p.signal } as never))
  } catch (e) {
    if (isNotFound(e)) throw new InboxUnsupported()
    throw e
  }
}

export const inbox = {
  async markSeen(ids: string[]) {
    const list = [...new Set(ids)].slice(0, 200)
    if (!list.length) return
    if (mockEnabled()) { for (const r of rows()) if (list.includes(r.id)) r.seen = true; return }
    try { await http.post('/api/v1/notifications/seen', { ids: list }) } catch { /* best effort: the badge reconciles on the next count */ }
  },
  async markRead(ids: string[]) {
    const list = [...new Set(ids)].slice(0, 200)
    if (!list.length) return
    if (mockEnabled()) { for (const r of rows()) if (list.includes(r.id)) { r.unread = false; r.seen = true }; return }
    await http.post('/api/v1/notifications/read', { ids: list })
  },
  async markAllRead() {
    if (mockEnabled()) { for (const r of rows()) { r.unread = false; r.seen = true }; return }
    await http.post('/api/v1/notifications/read-all', {})
  },
  async opened(id: string, source: 'INBOX' | 'PUSH' = 'INBOX') {
    if (mockEnabled()) { const r = rows().find(x => x.id === id); if (r) { r.unread = false; r.seen = true }; return }
    try { await http.post(`/api/v1/notifications/${encodeURIComponent(id)}/opened`, { source }) } catch { /* analytics + cross-device dismiss only */ }
  },
  async remove(id: string) {
    if (mockEnabled()) { mockRows = rows().filter(r => r.id !== id); return }
    await http.del(`/api/v1/notifications/${encodeURIComponent(id)}`)
  },
  /** Mute a person's notifications without unfollowing (contract §3.4). */
  async muteActor(userId: string) {
    if (mockEnabled()) return
    await http.post('/api/v1/notification-settings/muted-actors', { userId })
  },
  /** "Turn off this type": switch the category's push AND inbox off (Security is locked and refused client-side). */
  async turnOffCategory(category: string) {
    await notificationPrefs.put({ categories: [{ category, push: false, inbox: false }] })
  },
}
