/* =========================================================
   The public API client (docs/guest/BRIEF.md section 6).

   Pure and typed. It takes a `Transport` (the app's http layer in
   services/guestApi.js, a fake in the tests) and NEVER throws:
   every call answers { ok: true, value } or { ok: false, failure }.

   What it guarantees, and the tests prove:
     - GET only, no body, so nothing about the person (the nudge
       counters, the watch events) can ever ride along;
     - paths under the public prefix only (the transport adds
       /api/v1/public and the X-Guest-Id header; there is no token);
     - hidden, removed, private and never-existing all come back as
       the ONE `not_available` failure (the server answers one 404);
     - an answer is rebuilt field by field from the allow-list in
       ../types: unknown fields are dropped, bad ones are repaired
       or the row is skipped.

   Privacy: no logging, no storage. Search text exists only in the
   query of one call.
   ========================================================= */
import type {
  GuestAuthor, GuestComment, GuestFailure, GuestGateway, GuestMedia, GuestPage, GuestPost, GuestProfile, GuestRes, GuestTag, GuestTagPage, GuestTagRef, PageArgs,
} from '../types'

export interface Transport {
  /** GET `path` (relative to the public API) with the query. Resolve with the parsed JSON; reject with an error that has `status`
   *  (and `retryAfterSeconds` on a 429), or no `status` when the server could not be reached. */
  get(path: string, query?: Record<string, string | number | undefined>): Promise<unknown>
}

const good = <T>(value: T): GuestRes<T> => ({ ok: true, value })
const bad = (failure: GuestFailure): GuestRes<never> => ({ ok: false, failure })

/** Anything thrown by the transport → a failure. 404 (and 400, 410, 403: same answer for everything hidden) = not_available. */
export function failureOf(e: unknown): GuestFailure {
  const err = e as { status?: unknown; retryAfterSeconds?: unknown } | null
  if (!err || typeof err.status !== 'number') return { kind: 'offline' }
  if (err.status === 404 || err.status === 410 || err.status === 403 || err.status === 400) return { kind: 'not_available' }
  if (err.status === 429) {
    const s = typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0 ? Math.ceil(err.retryAfterSeconds) : 10
    return { kind: 'rate_limited', retryAfterSec: Math.min(s, 3600) }
  }
  return { kind: 'failed', status: err.status }
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown, max = 5000): string | null => (typeof v === 'string' ? v.slice(0, max) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const count = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0)
const ID = /^[A-Za-z0-9_-]{1,64}$/
/** Only an https address (or a path on our own media proxy) is a picture or a file a screen may load. */
const url = (v: unknown): string | null => (typeof v === 'string' && v.length <= 1000 && (/^https:\/\/\S+$/.test(v) || /^\/[A-Za-z0-9_\-./%]+$/.test(v)) ? v : null)

export function readAuthor(v: unknown): GuestAuthor | null {
  const o = obj(v)
  if (!o || typeof o.id !== 'string' || !ID.test(o.id) || typeof o.username !== 'string' || o.username.length === 0 || o.username.length > 40) return null
  return {
    id: o.id, username: o.username,
    displayName: str(o.displayName, 80) || o.username,
    avatarUrl: url(o.avatarUrl),
    verified: o.verified === true,
  }
}

function readMedia(v: unknown, i: number): GuestMedia | null {
  const o = obj(v)
  const u = o ? url(o.url) : null
  if (!o || !u) return null
  const k = String(o.kind ?? o.type ?? '').toLowerCase()
  return {
    position: num(o.position) ?? i,
    kind: k === 'video' ? 'video' : k === 'image' || k === 'photo' ? 'image' : 'other',
    url: u, width: num(o.width), height: num(o.height), durationMs: num(o.durationMs),
    /* The API names the cover `thumbnailUrl` (docs/guest/API.md); `posterUrl` is what the signed-in media descriptor calls it. */
    posterUrl: url(o.thumbnailUrl ?? o.posterUrl),
    hlsUrl: url(o.hlsUrl),
  }
}

export function readPost(v: unknown): GuestPost | null {
  const o = obj(v)
  if (!o || typeof o.id !== 'string' || !ID.test(o.id)) return null
  const author = readAuthor(o.author)
  if (!author) return null
  const media = (Array.isArray(o.media) ? o.media : []).map(readMedia).filter((m): m is GuestMedia => m !== null).sort((a, b) => a.position - b.position)
  const tags = (Array.isArray(o.tags) ? o.tags : []).map(readTagRef).filter((t): t is GuestTagRef => t !== null).slice(0, 30)
  return {
    id: o.id, kind: o.kind === 'reel' ? 'reel' : 'post',
    caption: str(o.caption, 5000) ?? '',
    language: str(o.language, 8),
    likeCount: count(o.likeCount), commentCount: count(o.commentCount),
    publishedAt: str(o.publishedAt, 40),
    media, tags, author,
  }
}

function readComment(v: unknown): GuestComment | null {
  const o = obj(v)
  if (!o || typeof o.id !== 'string' || !ID.test(o.id)) return null
  const author = readAuthor(o.author)
  const body = str(o.body, 5000)
  if (!author || body === null) return null
  return { id: o.id, body, createdAt: str(o.createdAt, 40), author }
}

function readProfile(v: unknown): GuestProfile | null {
  const o = obj(v)
  if (!o || typeof o.id !== 'string' || !ID.test(o.id) || typeof o.username !== 'string' || o.username.length === 0) return null
  return {
    id: o.id, username: o.username,
    displayName: str(o.displayName, 80) || o.username,
    avatarUrl: url(o.avatarUrl), bio: str(o.bio, 300) ?? '', verified: o.verified === true,
    followersCount: count(o.followersCount), followingCount: count(o.followingCount), postsCount: count(o.postsCount),
  }
}

/** A tag on a post: `{tag, displayName}` (tag = the canonical key). A bare string is accepted as both. */
function readTagRef(v: unknown): GuestTagRef | null {
  if (typeof v === 'string') return v.length > 0 && v.length <= 50 ? { tag: v, displayName: v } : null
  const o = obj(v)
  const t = o ? str(o.tag ?? o.name, 50) : null
  return t ? { tag: t, displayName: str(o?.displayName, 50) || t } : null
}

/** A tag with its count (trending, search): `{tag, displayName, postCount}`. */
function readTag(v: unknown): GuestTag | null {
  const r = readTagRef(v)
  if (!r) return null
  const o = obj(v)
  return { ...r, postCount: o ? num(o.postCount ?? o.count) : null }
}

/** `GET /tags/{tag}`: the page of posts plus the tag's own header (`tag`, `displayName`, `postCount`). */
function readTagPage(v: unknown): GuestTagPage | null {
  const page = readPage(v, readPost)
  const o = obj(v)
  if (!page || !o) return null
  const t = str(o.tag, 50)
  return { ...page, tag: t ?? '', displayName: str(o.displayName, 50) || t || '', postCount: num(o.postCount) }
}

function readPage<T>(v: unknown, row: (x: unknown) => T | null): GuestPage<T> | null {
  const o = obj(v)
  if (!o || !Array.isArray(o.items)) return null
  const items = o.items.map(row).filter((x): x is T => x !== null)
  return { items, next: typeof o.next === 'string' && o.next.length > 0 && o.next.length <= 400 ? o.next : null }
}

const MALFORMED: GuestFailure = { kind: 'failed', status: 502 }
const seg = (s: string) => encodeURIComponent(s)
/** A path of the PUBLIC api, built from its parts (each one encoded). Not a screen route, and written this way so the route linter does not read it as one. */
const at = (...parts: string[]): string => '/' + parts.map(seg).join('/')
const limitOf = (n: number | undefined, max: number): number | undefined => (n === undefined ? undefined : Math.max(1, Math.min(max, Math.trunc(n))))

export function createGuestApi(transport: Transport): GuestGateway {
  async function read<T>(path: string, query: Record<string, string | number | undefined> | undefined, parse: (v: unknown) => T | null): Promise<GuestRes<T>> {
    let raw: unknown
    try { raw = await transport.get(path, query) } catch (e) { return bad(failureOf(e)) }
    const value = parse(raw)
    return value === null ? bad(MALFORMED) : good(value)
  }
  const paging = (a: PageArgs | undefined, max: number) => ({ lang: a?.lang, cursor: a?.cursor ?? undefined, limit: limitOf(a?.limit, max) })
  return {
    reels: a => read(at('reels'), paging(a, 10), v => readPage(v, readPost)),
    posts: a => read(at('posts'), paging(a, 10), v => readPage(v, readPost)),
    post: id => read(at('posts', id), undefined, readPost),
    comments: (id, a) => read(at('posts', id, 'comments'), { cursor: a?.cursor ?? undefined, limit: limitOf(a?.limit, 20) }, v => readPage(v, readComment)),
    profile: u => read(at('users', u), undefined, readProfile),
    profilePosts: (u, a) => read(at('users', u, 'posts'), { cursor: a?.cursor ?? undefined, limit: limitOf(a?.limit, 20) }, v => readPage(v, readPost)),
    popularPeople: a => read(at('users', 'popular'), { cursor: a?.cursor ?? undefined, limit: limitOf(a?.limit, 20) }, v => readPage(v, readAuthor)),
    searchPeople: async (q, a) => {
      const text = q.trim()
      if (Array.from(text).length < 2) return good({ items: [], next: null })
      return read(at('search', 'users'), { q: text.slice(0, 80), limit: limitOf(a?.limit, 20) }, v => readPage(v, readAuthor))
    },
    searchTags: async (q, a) => {
      const text = q.trim()
      if (Array.from(text).length < 2) return good({ items: [], next: null })
      return read(at('search', 'tags'), { q: text.slice(0, 80), limit: limitOf(a?.limit, 20) }, v => readPage(v, readTag))
    },
    trendingTags: a => read(at('tags', 'trending'), { limit: limitOf(a?.limit, 20) }, v => readPage(v, readTag)),
    tag: (t, a) => read(at('tags', t), { cursor: a?.cursor ?? undefined, limit: limitOf(a?.limit, 20) }, readTagPage),
  }
}
