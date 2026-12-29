/* =========================================================
   In-memory notifications + mentions adapters — implement
   NotificationsGateway / MentionsGateway with no network.

   · Seeded inbox (mixed categories, one coalesced "and N others"
     row, one deliberately un-navigable system row) and a seeded
     "mentioned me" feed with keyset paging on `mentionedAt`.
   · Honest server semantics: filters compose (category wins over
     type), the newest-200 scan window, the exact unread counter,
     owner-scoped 404 on mark-read, ≤200 distinct ids on bulk
     mark, purge-read leaves unread rows alone.
   · `subscribe()` fans local mutations out as the same events the
     SSE stream would (`notification`, `unread-count`, `read`,
     `deleted`) and reports `onConnected` once.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { authorFrom, timeAgo } from '@/shared/api/adapters.js'
import type {
  MentionRow, MentionsGateway, NotificationActor, NotificationItem, NotificationLiveItem,
  NotificationsGateway, NotificationStreamHandlers,
} from '../types'

export interface NotificationsMockOptions {
  now?: () => number
}

const SCAN_WINDOW = 200

const PEOPLE: Record<string, { username: string; fullName: string; role?: string; verified?: boolean }> = {
  'u-aisha': { username: 'aisha.karim', fullName: 'Aisha Karim', role: 'SCHOLAR', verified: true },
  'u-omar': { username: 'omar.h', fullName: 'Omar Haddad' },
  'u-layla': { username: 'layla.s', fullName: 'Layla Saleh' },
  'u-yusuf': { username: 'yusuf.t', fullName: 'Yusuf Tahir', role: 'RESEARCHER', verified: true },
  'u-maryam': { username: 'maryam.n', fullName: 'Maryam Nasser' },
}

const CATEGORY_OF: Record<string, string> = {
  USER_MENTIONED: 'MENTIONS', MESSAGE_MENTION: 'MENTIONS',
  POST_NEW: 'POSTS', POST_REACTED: 'POSTS', POST_COMMENTED: 'POSTS', POST_COMMENT_REPLIED: 'POSTS',
  POST_SHARED: 'POSTS', POST_MENTIONED: 'POSTS',
  QUESTION_ANSWERED: 'QNA', ANSWER_ACCEPTED: 'QNA',
  PUBLICATION_LIKED: 'RESEARCH', PUBLICATION_COMMENTED: 'RESEARCH', PUBLICATION_CITED: 'RESEARCH',
  NEW_MESSAGE: 'CHAT', MESSAGE_REQUEST: 'CHAT',
  NEW_FOLLOWER: 'SOCIAL', CONNECTION_REQUEST: 'SOCIAL',
  SYSTEM_MESSAGE: 'SYSTEM', TRENDING_DIGEST: 'SYSTEM',
}
const categoryOf = (type: string) => CATEGORY_OF[type] || 'SYSTEM'

interface Seed {
  type: string
  actor: string | null
  title: string
  body: string
  minutesAgo: number
  read?: boolean
  resource?: [type: string, id: string]
  aggregate?: number
  lastActor?: string
  deepLink?: string | null
}

const SEEDS: Seed[] = [
  { type: 'POST_REACTED', actor: 'u-aisha', title: 'Aisha Karim and 4 others reacted to your post', body: 'The ethics of citation in classical scholarship', minutesAgo: 6, resource: ['Post', 'p-101'], aggregate: 5, lastActor: 'u-omar' },
  { type: 'POST_COMMENTED', actor: 'u-omar', title: 'Omar Haddad commented on your post', body: '"This matches the manuscript I photographed last week."', minutesAgo: 25, resource: ['Post', 'p-101'] },
  { type: 'NEW_FOLLOWER', actor: 'u-layla', title: 'Layla Saleh started following you', body: '', minutesAgo: 70, resource: ['User', 'u-layla'] },
  { type: 'QUESTION_ANSWERED', actor: 'u-yusuf', title: 'Yusuf Tahir answered your question', body: 'How should variant readings be cited?', minutesAgo: 140, resource: ['Question', 'q-17'] },
  { type: 'USER_MENTIONED', actor: 'u-maryam', title: 'Maryam Nasser mentioned you', body: '@you could you review the chain comparison?', minutesAgo: 300, resource: ['Post', 'p-88'] },
  { type: 'PUBLICATION_CITED', actor: 'u-aisha', title: 'Your paper was cited', body: 'Dating methods for undated codices', minutesAgo: 720, read: true, resource: ['Research', 'r-9'] },
  { type: 'MESSAGE_REQUEST', actor: 'u-omar', title: 'Omar Haddad wants to message you', body: '', minutesAgo: 1500, read: true, resource: ['Conversation', 'c-request'] },
  { type: 'TRENDING_DIGEST', actor: null, title: 'Trending in Hadith studies', body: 'Five discussions you might like', minutesAgo: 2000, read: true, deepLink: null },
  { type: 'SYSTEM_MESSAGE', actor: null, title: 'Welcome to Nibras', body: 'Complete your profile to get better recommendations.', minutesAgo: 4000, read: true, deepLink: '' },
]

function err(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message, { errorCode: code, message })
}

const LINK: Record<string, (id: string) => string> = {
  Post: id => `/posts/${id}`, Question: id => `/qna/${id}`, Research: id => `/research/${id}`,
  User: id => `/u/${id}`, Conversation: id => `/chat/${id}`,
}

/** The adapter plus a test hook that pushes a live row through the stream. */
export type NotificationsMock = NotificationsGateway & {
  deliver(partial?: Partial<NotificationItem>): void
}

export function createNotificationsMock(opts: NotificationsMockOptions = {}): NotificationsMock {
  const now = opts.now ?? Date.now
  const ago = (min: number) => new Date(now() - min * 60_000).toISOString()
  const actorOf = (id: string | null): NotificationActor => {
    const p = id ? PEOPLE[id] : undefined
    return authorFrom({ id: id ?? '', username: p?.username, fullName: p?.fullName, role: p?.role, verified: p?.verified }) as NotificationActor
  }

  let seq = 0
  const rows: NotificationItem[] = SEEDS.map(s => {
    const id = `n-${++seq}`
    const created = ago(s.minutesAgo)
    const resource = s.resource
    return {
      id,
      type: s.type,
      category: categoryOf(s.type),
      title: s.title,
      body: s.body,
      _actor: actorOf(s.actor),
      aggregateCount: s.aggregate ?? 1,
      lastActorId: s.lastActor ?? null,
      lastActorUsername: s.lastActor ? PEOPLE[s.lastActor]?.username ?? '' : '',
      resourceId: resource?.[1] ?? null,
      resourceType: resource?.[0] ?? null,
      deepLink: s.deepLink !== undefined ? (s.deepLink || null) : (resource ? LINK[resource[0]]?.(resource[1]) ?? null : null),
      unread: !s.read,
      readAt: s.read ? ago(Math.round(s.minutesAgo / 2)) : null,
      time: timeAgo(created),
      createdAt: created,
    }
  })

  const subscribers = new Set<NotificationStreamHandlers>()
  const unread = () => rows.filter(r => r.unread).length
  const fan = <K extends keyof NotificationStreamHandlers>(key: K, payload: any) => {
    for (const s of [...subscribers]) { try { (s[key] as any)?.(payload) } catch { /* isolate consumers */ } }
  }
  const pushCount = () => fan('onUnreadCount', unread())

  const inbox = () => rows.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, SCAN_WINDOW)
  function pageOf(list: NotificationItem[], page: number, size: number) {
    const start = page * size
    return { items: list.slice(start, start + size), total: list.length, hasMore: start + size < list.length, page }
  }
  const find = (id: string) => rows.find(r => r.id === id)

  const gateway: NotificationsGateway = {
    async list({ category, type, unread: onlyUnread, page = 0, size = 30 } = {}) {
      let out = inbox()
      const types = type == null ? null : Array.isArray(type) ? type : [type]
      // Filters compose (AND); when both are sent the server lets category win.
      if (category) out = out.filter(r => r.category === category)
      else if (types?.length) out = out.filter(r => !!r.type && types.includes(r.type))
      if (onlyUnread) out = out.filter(r => r.unread)
      return pageOf(out, page, size)
    },
    async unreadList({ page = 0, size = 20 } = {}) {
      return pageOf(inbox().filter(r => r.unread), page, size)
    },
    async unreadCount(category) {
      return category ? inbox().filter(r => r.unread && r.category === category).length : unread()
    },
    async markAllRead() {
      const readAt = new Date(now()).toISOString()
      for (const r of rows) if (r.unread) { r.unread = false; r.readAt = readAt }
      fan('onRead', { allRead: true })
      pushCount()
    },
    async markRead(id) {
      const r = find(id)
      if (!r) err(404, 'NOTIFICATION_NOT_FOUND', 'That notification no longer exists.')
      if (r.unread) { r.unread = false; r.readAt = new Date(now()).toISOString() }
      fan('onRead', { ids: [id] })
      pushCount()
    },
    async markReadBulk(ids) {
      const distinct = [...new Set(ids || [])].slice(0, 200)
      let updated = 0
      const done: string[] = []
      for (const id of distinct) {
        const r = find(id)
        if (r?.unread) { r.unread = false; r.readAt = new Date(now()).toISOString(); updated += 1; done.push(id) }
      }
      if (done.length) { fan('onRead', { ids: done }); pushCount() }
      return updated
    },
    async markCategoryRead(category) {
      let updated = 0
      const done: string[] = []
      for (const r of inbox()) {
        if (r.unread && r.category === category) { r.unread = false; r.readAt = new Date(now()).toISOString(); updated += 1; done.push(r.id) }
      }
      if (done.length) { fan('onRead', { ids: done }); pushCount() }
      return updated
    },
    async remove(id) {
      const i = rows.findIndex(r => r.id === id)
      if (i < 0) return                      // foreign/unknown id is a 204 no-op
      rows.splice(i, 1)
      fan('onDeleted', { ids: [id] })
      pushCount()
    },
    async deleteRead() {
      const before = rows.length
      for (let i = rows.length - 1; i >= 0; i--) if (!rows[i].unread) rows.splice(i, 1)
      const deleted = before - rows.length
      fan('onDeleted', { ids: [], allRead: true, deleted })
      return deleted
    },
    subscribe(handlers = {}) {
      subscribers.add(handlers)
      const t = setTimeout(() => { handlers.onConnected?.({ mock: true }); handlers.onUnreadCount?.(unread()) }, 0)
      return () => { clearTimeout(t); subscribers.delete(handlers) }
    },
  }

  /* Test hook (not part of the contract): a coalesced bump (same id) floats the
     row to the top and marks it unread again; anything else is a new row. */
  function deliver(partial: Partial<NotificationItem> = {}) {
    const created = new Date(now()).toISOString()
    const existing = partial.id ? find(partial.id) : undefined
    if (existing) {
      Object.assign(existing, partial, { unread: true, readAt: null, createdAt: created, time: timeAgo(created) })
      fan('onNotification', { ...existing, coalesced: true, groupKey: null } satisfies NotificationLiveItem)
    } else {
      const row: NotificationItem = {
        id: `n-${++seq}`, type: 'POST_COMMENTED', category: 'POSTS', title: 'New activity', body: '', _actor: actorOf(null),
        aggregateCount: 1, lastActorId: null, lastActorUsername: '', resourceId: null, resourceType: null, deepLink: null,
        unread: true, readAt: null, time: timeAgo(created), createdAt: created, ...partial,
      }
      rows.unshift(row)
      fan('onNotification', { ...row, coalesced: false, groupKey: null } satisfies NotificationLiveItem)
    }
    pushCount()
  }

  return Object.assign(gateway, { deliver })
}

/* ---------- mentions ---------- */

const MENTION_SEEDS: { sourceType: string; sourceId: string; parentId?: string; actor: string; snippet: string; minutesAgo: number; deepLink: string }[] = [
  { sourceType: 'POST', sourceId: 'p-88', actor: 'u-maryam', snippet: '@you could you review the chain comparison?', minutesAgo: 300, deepLink: '/posts/p-88' },
  { sourceType: 'COMMENT', sourceId: 'cm-12', parentId: 'p-101', actor: 'u-omar', snippet: 'Agree with @you on the dating — see the watermark.', minutesAgo: 900, deepLink: '/posts/p-101' },
  { sourceType: 'ANSWER', sourceId: 'a-4', parentId: 'q-17', actor: 'u-yusuf', snippet: 'As @you noted in the original question…', minutesAgo: 2600, deepLink: '/qna/q-17' },
  { sourceType: 'RESEARCH_COMMENT', sourceId: 'rc-2', parentId: 'r-9', actor: 'u-aisha', snippet: '@you the appendix table needs a source.', minutesAgo: 5200, deepLink: '/research/r-9' },
]

export function createMentionsMock(opts: NotificationsMockOptions = {}): MentionsGateway {
  const now = opts.now ?? Date.now
  const rows: MentionRow[] = MENTION_SEEDS.map(m => {
    const at = new Date(now() - m.minutesAgo * 60_000).toISOString()
    const p = PEOPLE[m.actor]
    return {
      key: `${m.sourceType}:${m.sourceId}`, sourceType: m.sourceType, sourceId: m.sourceId, parentId: m.parentId ?? null,
      snippet: m.snippet, mentionedAt: at, createdAt: at, time: timeAgo(at), deepLink: m.deepLink,
      _actor: authorFrom({ id: m.actor, username: p?.username, fullName: p?.fullName, role: p?.role, verified: p?.verified }) as NotificationActor,
    }
  })
  const clicks: { query: string | null; targetUserId: string }[] = []

  return {
    async suggest(q, limit = 6) {
      const needle = String(q || '').replace(/^@/, '').trim().toLowerCase()
      const hits = Object.entries(PEOPLE).filter(([, p]) =>
        !needle || p.username.toLowerCase().startsWith(needle) || p.fullName.toLowerCase().split(' ').some(w => w.startsWith(needle)))
      return hits.slice(0, Math.max(1, limit)).map(([id, p]) => authorFrom({ id, username: p.username, fullName: p.fullName, role: p.role, verified: p.verified }) as NotificationActor)
    },
    async click(query, targetUserId) {
      if (!targetUserId) err(400, 'MISSING_PARAMETER', 'targetUserId is required.')
      clicks.push({ query: query || null, targetUserId })
    },
    async parse(text) {
      const tokens: { raw: string; handle: string; start: number; end: number; kind: 'USER' | 'FOLLOWERS' }[] = []
      const re = /@([A-Za-z0-9._]+)/g
      for (let m = re.exec(text || ''); m; m = re.exec(text || '')) {
        tokens.push({ raw: m[0], handle: m[1], start: m.index, end: m.index + m[0].length, kind: m[1] === 'followers' ? 'FOLLOWERS' : 'USER' })
      }
      return { text, tokens }
    },
    async me({ limit = 20, cursor } = {}) {
      const sorted = rows.slice().sort((a, b) => Date.parse(b.mentionedAt!) - Date.parse(a.mentionedAt!))
      const older = cursor ? sorted.filter(r => Date.parse(r.mentionedAt!) < Date.parse(cursor)) : sorted
      return older.slice(0, Math.min(100, Math.max(1, limit)))
    },
  }
}

export function createMockGateways(opts: NotificationsMockOptions = {}): Partial<Gateways> {
  return { notifications: createNotificationsMock(opts), mentions: createMentionsMock(opts) }
}
