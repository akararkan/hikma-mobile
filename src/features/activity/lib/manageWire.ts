/* =========================================================
   Your activity, manage page: the wire format and its parser.
   Contract: nibras-backend/docs/activity-manage/PHASE0_REPORT.md §6.1.

   Pure (no '@/' imports): node --test imports it directly
   (npm run test:activitymanage). The one thing it cannot do by
   itself is turn a relative media path into a URL, so the caller
   passes `assetUrl`.

   Nothing here invents a field. A row the server marks
   `available: false` carries no post content at all, and an
   unknown shape becomes an unavailable row rather than a crash.
   A row is identified by `kind:id` (post and comment ids live in
   different spaces, but the pair is the contract).
   ========================================================= */

export type ManageTab = 'posts' | 'comments' | 'likes'
export const MANAGE_TABS: readonly ManageTab[] = ['posts', 'comments', 'likes']
export const isManageTab = (s: unknown): s is ManageTab => MANAGE_TABS.includes(s as ManageTab)

export type ManageKind = 'post' | 'reel' | 'story' | 'comment' | 'reply'
export type ManageAudience = 'public' | 'followers' | 'only_me'
export type ReviewState = 'under_review' | 'removed'

export interface ManageAuthor { id: string; name: string; username: string | null; verified: boolean; avatarUrl: string | null }

/** A post, reel or story as the row shows it (a "summary", never the full post). */
export interface ManageContent {
  id: string
  kind: 'post' | 'reel' | 'story'
  caption: string | null
  thumbUrl: string | null
  aspect: number | null
  durationMs: number | null
  mediaCount: number | null
  /** Stories only, epoch ms. */
  expiresAt: number | null
  author: ManageAuthor | null
}

export interface ManageItem {
  id: string
  /** `${kind}:${id}`, the identity of the row inside a tab. */
  key: string
  tab: ManageTab
  kind: ManageKind
  /** Epoch ms. Posts tab: when it was published. Comments: when written. Likes: when I liked it. */
  at: number
  available: boolean
  audience: ManageAudience | null
  reviewState: ReviewState | null
  editedAt: number | null
  canEdit: boolean
  canChangeAudience: boolean
  /** false = the owner cannot delete it (held or removed by moderators). Delete is hidden and the row cannot be picked. */
  canDelete: boolean
  content: ManageContent | null
  comment: { id: string; text: string; postId: string | null; parentId: string | null } | null
}

export interface ManagePage { items: ManageItem[]; nextCursor: string | null; serverTime: number | null }
export interface ManageSummary { counts: Record<ManageTab, number>; countCap: number; serverTime: number | null }

/** `done` + `skipped` = the number of distinct valid ids sent. Never any text. */
export interface BulkResult {
  done: number
  skipped: number
  doneIds: string[]
  /** Posts delete only: the ids Undo can restore (posts and reels, not stories). */
  restorableIds: string[]
  /** Likes remove only: what was removed, with the original like time. */
  doneItems: LikeRef[]
}

export type LikeKind = 'post' | 'reel' | 'comment'
export interface LikeRef { id: string; kind: LikeKind; likedAt?: string }

export const rowKey = (kind: string, id: string) => `${kind}:${id}`

const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v))
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const ms = (v: unknown): number => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : Number.NaN }
const msOrNull = (v: unknown): number | null => { const t = ms(v); return Number.isFinite(t) ? t : null }

const KINDS: Record<ManageTab, readonly ManageKind[]> = {
  posts: ['post', 'reel', 'story'],
  comments: ['comment', 'reply'],
  likes: ['post', 'reel', 'comment'],
}

function authorFrom(a: any, media: (u: unknown) => string | null): ManageAuthor | null {
  if (!a?.id) return null
  return {
    id: String(a.id),
    name: String(a.name || a.username || ''),
    username: str(a.username),
    verified: Boolean(a.verified),
    avatarUrl: media(a.avatarUrl),
  }
}

function contentFrom(c: any, media: (u: unknown) => string | null): ManageContent | null {
  if (!c?.id) return null
  const kind = c.kind === 'reel' || c.kind === 'story' ? c.kind : 'post'
  return {
    id: String(c.id),
    kind,
    caption: str(c.caption),
    thumbUrl: media(c.thumbUrl),
    aspect: typeof c.aspect === 'number' && c.aspect > 0 ? c.aspect : null,
    durationMs: num(c.durationMs),
    mediaCount: num(c.mediaCount),
    expiresAt: msOrNull(c.expiresAt),
    author: authorFrom(c.author, media),
  }
}

/** Wire → row. `kindFallback` is only used when the server sends no kind at all. */
export function parseManageItem(raw: any, tab: ManageTab, assetUrl: (u: string) => string = (u) => u): ManageItem {
  const media = (u: unknown): string | null => { const s = str(u); return s ? assetUrl(s) : null }
  const id = String(raw?.id ?? '')
  const wanted = String(raw?.kind ?? '') as ManageKind
  const kind: ManageKind = KINDS[tab].includes(wanted) ? wanted : KINDS[tab][0]!
  const available = raw?.available !== false
  const audience = raw?.audience === 'public' || raw?.audience === 'followers' || raw?.audience === 'only_me' ? raw.audience : null
  const reviewState: ReviewState | null = raw?.reviewState === 'under_review' || raw?.reviewState === 'removed' ? raw.reviewState : null
  const row: ManageItem = {
    id,
    key: rowKey(kind, id),
    tab,
    kind,
    at: ms(raw?.at),
    available,
    audience,
    reviewState,
    editedAt: msOrNull(raw?.editedAt),
    canEdit: raw?.canEdit === true && reviewState == null,
    canChangeAudience: raw?.canChangeAudience === true && reviewState == null,
    /* false for a post held or removed by moderators: the server refuses its owner's delete (and skips it in bulk). */
    canDelete: raw?.canDelete !== false && reviewState !== 'removed',
    content: null,
    comment: null,
  }
  /* The user's own comment text is part of an unavailable comment row (existing contract), nothing else is. */
  if (raw?.comment?.id) {
    row.comment = {
      id: String(raw.comment.id),
      text: String(raw.comment.text ?? ''),
      postId: str(raw.comment.postId),
      parentId: str(raw.comment.parentId),
    }
  }
  if (available) row.content = contentFrom(raw?.content, media)
  return row
}

export function parseManagePage(raw: any, tab: ManageTab, assetUrl?: (u: string) => string): ManagePage {
  const items = Array.isArray(raw?.items) ? raw.items.map((x: unknown) => parseManageItem(x, tab, assetUrl)).filter((i: ManageItem) => i.id) : []
  return { items, nextCursor: str(raw?.nextCursor), serverTime: msOrNull(raw?.serverTime) }
}

export function parseSummary(raw: any): ManageSummary {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.trunc(x) : 0 }
  return {
    counts: { posts: n(raw?.counts?.posts), comments: n(raw?.counts?.comments), likes: n(raw?.counts?.likes) },
    countCap: Number(raw?.countCap) > 0 ? Number(raw.countCap) : 10_000,
    serverTime: msOrNull(raw?.serverTime),
  }
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

export function parseBulkResult(raw: any): BulkResult {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.trunc(x) : 0 }
  const items: LikeRef[] = Array.isArray(raw?.doneItems)
    ? raw.doneItems.filter((i: any) => i?.id).map((i: any) => ({
      id: String(i.id),
      kind: (i.kind === 'comment' || i.kind === 'reel' ? i.kind : 'post') as LikeKind,
      likedAt: str(i.likedAt) ?? undefined,
    }))
    : []
  return { done: n(raw?.done), skipped: n(raw?.skipped), doneIds: strList(raw?.doneIds), restorableIds: strList(raw?.restorableIds), doneItems: items }
}

/** Epoch ms → the ISO instant the server sent, keeping milliseconds (a like's original time round-trips). */
export const isoOf = (atMs: number): string | undefined => (Number.isFinite(atMs) ? new Date(atMs).toISOString() : undefined)

/* ── request bodies ────────────────────────────────────────────────── */

/** At most 100 distinct, non-empty ids per request (the server's own limit). */
export const BULK_LIMIT = 100
export function idsBody(ids: readonly string[]): { ids: string[] } {
  return { ids: [...new Set(ids.map(String).filter(Boolean))].slice(0, BULK_LIMIT) }
}

export function likeItemsBody(items: readonly LikeRef[]): { items: LikeRef[] } {
  const seen = new Set<string>()
  const out: LikeRef[] = []
  for (const i of items) {
    const k = `${i.kind === 'comment' ? 'comment' : 'post'}:${i.id}`
    if (!i.id || seen.has(k)) continue
    seen.add(k)
    out.push(i.likedAt ? { id: i.id, kind: i.kind, likedAt: i.likedAt } : { id: i.id, kind: i.kind })
  }
  return { items: out.slice(0, BULK_LIMIT) }
}

/** The row's like as a request item (the original like time is sent so the server can find an orphaned like). */
export function likeRefOf(item: Pick<ManageItem, 'id' | 'kind' | 'at'>): LikeRef {
  const kind: LikeKind = item.kind === 'comment' ? 'comment' : item.kind === 'reel' ? 'reel' : 'post'
  return { id: item.id, kind, likedAt: isoOf(item.at) }
}

/** Chunks of at most 100, order kept (a pending batch that grew past the limit is sent in several requests). */
export function chunk<T>(list: readonly T[], size = BULK_LIMIT): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}
