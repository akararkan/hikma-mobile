/* =========================================================
   Your activity v2: the client for the new endpoints.
   Contract: nibras-backend/docs/activity/ACTIVITY_API.md.

   Ids and every field arrive as the server sends them; nothing here
   builds a sentence. An unavailable row carries no content at all
   (privacy rule 4), and the client never fetches more for it.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { assetUrl } from '@/shared/api/config.js'

export type ActivityCategory = 'reels' | 'posts' | 'likes' | 'comments' | 'searches'
export const ACTIVITY_CATEGORIES: readonly ActivityCategory[] = ['reels', 'posts', 'likes', 'comments', 'searches']
export const isActivityCategory = (s: unknown): s is ActivityCategory => ACTIVITY_CATEGORIES.includes(s as ActivityCategory)

export interface ActivityAuthor { id: string; name: string; username?: string | null; verified?: boolean; avatarUrl?: string | null }
export interface ActivityContent {
  id: string
  kind: 'reel' | 'post' | 'research' | 'question'
  caption?: string | null
  thumbUrl?: string | null
  aspect?: number | null
  durationMs?: number | null
  author?: ActivityAuthor | null
}
export interface ActivityEntry {
  /** Row id, unique within its category. */
  id: string
  category: ActivityCategory
  /** Epoch ms (parsed from the ISO `at`). */
  at: number
  available: boolean
  content?: ActivityContent | null
  view?: { count: number; watchMs: number; completed: boolean } | null
  comment?: { id: string; text: string; postId?: string | null; parentId?: string | null } | null
  search?: { term: string; kind: 'text' | 'hashtag' } | null
}

export interface ActivityPageResult { items: ActivityEntry[]; nextCursor: string | null; serverTime: number | null }
export interface ActivitySummary {
  counts: Partial<Record<ActivityCategory | 'saves', number>>
  countCap: number
  historyPaused: boolean
  autoDeleteDays: number | null
  serverTime: number | null
}
export interface ActivitySettings { historyPaused: boolean; autoDeleteDays: number | null }
export interface ListQuery {
  cursor?: string | null
  limit?: number
  type?: string | null
  from?: string | null
  to?: string | null
  sort?: 'desc' | 'asc' | 'relevant'
  signal?: AbortSignal
}
export interface ViewEvent {
  eventId: string
  contentType: 'post' | 'reel'
  contentId: string
  watchMs: number
  durationMs: number | null
  completed: boolean
  at: string
}

const BASE = '/api/v1/users/me/activity'
const ms = (iso: unknown): number => { const t = Date.parse(String(iso ?? '')); return Number.isFinite(t) ? t : Number.NaN }
const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v))
const media = (u: unknown): string | null => { const s = str(u); return s ? assetUrl(s) : null }

/** Wire → entry. Unknown shapes become an unavailable row rather than a crash. */
export function entryFrom(raw: any, category: ActivityCategory): ActivityEntry {
  const available = raw?.available !== false
  const base: ActivityEntry = { id: String(raw?.id ?? ''), category: (raw?.category as ActivityCategory) || category, at: ms(raw?.at), available }
  if (raw?.comment?.id) {
    base.comment = { id: String(raw.comment.id), text: String(raw.comment.text ?? ''), postId: str(raw.comment.postId), parentId: str(raw.comment.parentId) }
  }
  if (!available) return base
  const c = raw?.content
  if (c?.id) {
    base.content = {
      id: String(c.id),
      kind: (c.kind as ActivityContent['kind']) || 'post',
      caption: str(c.caption),
      thumbUrl: media(c.thumbUrl),
      aspect: typeof c.aspect === 'number' && c.aspect > 0 ? c.aspect : null,
      durationMs: typeof c.durationMs === 'number' ? c.durationMs : null,
      author: c.author?.id ? {
        id: String(c.author.id),
        name: String(c.author.name || c.author.username || ''),
        username: str(c.author.username),
        verified: Boolean(c.author.verified),
        avatarUrl: media(c.author.avatarUrl),
      } : null,
    }
  }
  if (raw?.view) base.view = { count: Math.max(1, Number(raw.view.count) || 1), watchMs: Number(raw.view.watchMs) || 0, completed: Boolean(raw.view.completed) }
  if (raw?.search?.term != null) base.search = { term: String(raw.search.term), kind: raw.search.kind === 'hashtag' ? 'hashtag' : 'text' }
  return base
}

export const activityV2 = {
  async summary(signal?: AbortSignal): Promise<ActivitySummary> {
    const r: any = await http.get(`${BASE}/summary`, undefined, { signal })
    return {
      counts: r?.counts ?? {},
      countCap: Number(r?.countCap) || 10000,
      historyPaused: Boolean(r?.historyPaused),
      autoDeleteDays: r?.autoDeleteDays == null ? null : Number(r.autoDeleteDays),
      serverTime: r?.serverTime ? ms(r.serverTime) : null,
    }
  },
  async list(category: ActivityCategory, q: ListQuery = {}): Promise<ActivityPageResult> {
    const r: any = await http.get(`${BASE}/${category}`, {
      cursor: q.cursor || undefined,
      limit: q.limit,
      type: q.type || undefined,
      from: q.from || undefined,
      to: q.to || undefined,
      sort: q.sort && q.sort !== 'desc' ? q.sort : undefined,
    }, { signal: q.signal })
    const items = Array.isArray(r?.items) ? r.items.map((x: any) => entryFrom(x, category)) : []
    return { items, nextCursor: str(r?.nextCursor), serverTime: r?.serverTime ? ms(r.serverTime) : null }
  },
  remove(category: ActivityCategory, id: string): Promise<unknown> {
    return http.del(`${BASE}/${category}/${encodeURIComponent(id)}`)
  },
  async settings(): Promise<ActivitySettings> {
    const r: any = await http.get(`${BASE}/settings`)
    return { historyPaused: Boolean(r?.historyPaused), autoDeleteDays: r?.autoDeleteDays == null ? null : Number(r.autoDeleteDays) }
  },
  async saveSettings(s: ActivitySettings): Promise<ActivitySettings> {
    const r: any = await http.put(`${BASE}/settings`, s)
    return { historyPaused: Boolean(r?.historyPaused ?? s.historyPaused), autoDeleteDays: r?.autoDeleteDays === undefined ? s.autoDeleteDays : (r.autoDeleteDays == null ? null : Number(r.autoDeleteDays)) }
  },
  events(events: ViewEvent[]): Promise<unknown> {
    return http.post(`${BASE}/events`, { events })
  },
}
