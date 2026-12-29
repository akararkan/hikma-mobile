/* =========================================================
   Mock "world" shared by the posts, feeds and reels mock adapters.

   One seeded, deterministic in-memory social graph of posts,
   comments, reels and sounds. `createPostsWorld()` returns a fresh
   isolated copy (tests / previews never leak into each other), with
   a fixed clock that advances one second per write so new rows sort
   after the seed. Each feature's `createMockGateways()` builds its
   own world by default; pass one world to several to share state
   (a like in the feed then shows on the post screen).

   Pure data + helpers: no network, no src/mocks, no React.
   ========================================================= */
import { ApiError } from '@/shared/api/http.js'
import type {
  Post, PostAuthor, PostComment, PostMedia, PostMediaRow, QuestionFeedItem, ResearchFeedItem, ShareRecord,
} from '../types'
import type { Sound } from '@/features/reels/types'

export const MOCK_ME_ID = 'u-amina'
/** Fixed "now" of the seed world. */
export const MOCK_NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

export const apiError = (status: number, code: string, message: string, extra?: Record<string, any>) =>
  new ApiError(status, code, message, { errorCode: code, message, ...extra })

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/* ---------- people ---------- */

interface Person { id: string; fname: string; lname: string; username: string; role: string }

export const PEOPLE: readonly Person[] = [
  { id: 'u-amina', fname: 'Amina', lname: 'Tahir', username: 'amina.tahir', role: 'SCHOLAR' },
  { id: 'u-karwan', fname: 'Karwan', lname: 'Ali', username: 'karwan.ali', role: 'RESEARCHER' },
  { id: 'u-yusuf', fname: 'Yusuf', lname: 'al-Mubarak', username: 'yusuf.mubarak', role: 'SCHOLAR' },
  { id: 'u-zeynep', fname: 'Zeynep', lname: 'Kaya', username: 'zeynep.kaya', role: 'RESEARCHER' },
  { id: 'u-hana', fname: 'Hana', lname: 'Saleh', username: 'hana.saleh', role: 'MEMBER' },
  { id: 'u-dilan', fname: 'Dilan', lname: 'Baban', username: 'dilan.baban', role: 'MEMBER' },
  { id: 'u-omar', fname: 'Omar', lname: 'Hadi', username: 'omar.hadi', role: 'MEMBER' },
  { id: 'u-nadir', fname: 'Nadir', lname: 'Rashid', username: 'nadir.rashid', role: 'MEMBER' },
]

const GRADIENTS = ['#002147', '#4e6580', '#4a6b8a', '#8a4a5b', '#5b7a67', '#6b5b8a']

const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '··'
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function authorOf(id: string): PostAuthor {
  const p = PEOPLE.find(x => x.id === id)
  if (!p) return { id, full: 'Member', handle: '', initials: '··', avc: GRADIENTS[0], profileImage: null, verified: false, role: 'MEMBER', deleted: false }
  const full = `${p.fname} ${p.lname}`
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return {
    id, full, handle: p.username, initials: initialsOf(full), avc: GRADIENTS[h % GRADIENTS.length],
    profileImage: null, verified: p.role !== 'MEMBER', role: p.role, deleted: false,
  }
}

/* ---------- time ---------- */

export function timeAgoFrom(iso: string | null | undefined, now: number): string {
  if (!iso) return ''
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60); if (m < 60) return `${m}m`
  const h = Math.floor(m / 60); if (h < 24) return `${h}h`
  const d = Math.floor(h / 24); if (d < 7) return `${d}d`
  return new Date(iso).toISOString().slice(0, 10)
}

/* ---------- seed builders ---------- */

const MEDIA_HOST = 'https://media.mock.nibras.test'

function imageMedia(id: string): PostMedia {
  const url = `${MEDIA_HOST}/posts/${id}.jpg`
  return {
    type: 'IMAGE', url, label: 'image', bg: `center/cover no-repeat url("${url}")`, ratio: '16/10',
    variants: null, blurhash: null, width: null, height: null, assetId: null,
  }
}

function videoMedia(id: string): PostMedia {
  return {
    type: 'VIDEO', url: `${MEDIA_HOST}/reels/${id}.mp4`, poster: `${MEDIA_HOST}/reels/${id}.jpg`, label: 'video',
    bg: 'linear-gradient(160deg,#1a2836,#0b131d)', ratio: '9/16', variants: { hls: `${MEDIA_HOST}/reels/${id}/master.m3u8` },
  }
}

interface PostSeed {
  id: string; authorId: string; minsAgo: number; body: string
  type?: string; image?: boolean; location?: string
  likes: number; comments: number; shares: number; views: number; saves: number
  sharedPostId?: string; liked?: boolean; saved?: boolean; soundId?: string
}

const POST_SEEDS: PostSeed[] = [
  { id: 'p-1', authorId: 'u-karwan', minsAgo: 38, body: 'Folio 12 recto under raking light. The erasure beneath the third line is not damage; somebody changed their mind.', image: true, location: 'Duhok', likes: 84, comments: 3, shares: 6, views: 1240, saves: 19 },
  { id: 'p-2', authorId: 'u-yusuf', minsAgo: 95, body: 'A reminder that a weak chain is not a forged text. The classical critics kept those two verdicts apart, and so should we.', likes: 212, comments: 2, shares: 31, views: 4410, saves: 77, liked: true },
  { id: 'p-3', authorId: 'u-zeynep', minsAgo: 180, body: 'Archive notes: the 1840 court register records the same dispute three times, each in a different hand.', image: true, likes: 41, comments: 1, shares: 2, views: 690, saves: 8 },
  { id: 'p-4', authorId: 'u-hana', minsAgo: 320, body: 'Finished the first quarter of al-Muwafaqat. Slow reading is the only reading that works with this book.', likes: 29, comments: 0, shares: 0, views: 310, saves: 4 },
  { id: 'p-5', authorId: 'u-omar', minsAgo: 540, body: 'Ink recipes from three scribal manuals, compared. Iron gall is the common thread.', image: true, likes: 133, comments: 0, shares: 12, views: 2080, saves: 40, saved: true },
  { id: 'p-6', authorId: 'u-dilan', minsAgo: 800, body: 'Reading circle tonight, open to anyone who did the reading.', likes: 17, comments: 0, shares: 1, views: 190, saves: 2 },
  { id: 'p-7', authorId: 'u-amina', minsAgo: 1500, body: 'Five universal maxims, in the order we actually teach them. Slides attached to the next post.', likes: 301, comments: 0, shares: 22, views: 5200, saves: 120 },
  { id: 'p-8', authorId: 'u-amina', minsAgo: 2100, body: 'This is the detail worth stopping on: a glossator who disagrees with the copy he is writing in.', type: 'REPOST', sharedPostId: 'p-1', likes: 12, comments: 0, shares: 1, views: 214, saves: 3 },
]

interface ReelSeed { id: string; authorId: string; minsAgo: number; body: string; soundId: string | null; likes: number; comments: number; shares: number; views: number; durationMs: number }

const REEL_SEEDS: ReelSeed[] = [
  { id: 'r-01', authorId: 'u-amina', minsAgo: 95, body: 'Why "certainty is not lifted by doubt" is the most quoted maxim in the classical manuals.', soundId: 'snd-05', likes: 412, comments: 2, shares: 24, views: 18420, durationMs: 42000 },
  { id: 'r-02', authorId: 'u-omar', minsAgo: 240, body: 'Cutting a reed pen in under a minute.', soundId: 'snd-01', likes: 880, comments: 0, shares: 61, views: 40100, durationMs: 38000 },
  { id: 'r-03', authorId: 'u-karwan', minsAgo: 600, body: 'Reading a palimpsest with a phone torch.', soundId: 'snd-01', likes: 233, comments: 0, shares: 9, views: 9400, durationMs: 51000 },
  { id: 'r-04', authorId: 'u-yusuf', minsAgo: 1300, body: 'Three questions to ask before trusting a chain.', soundId: null, likes: 540, comments: 0, shares: 44, views: 22000, durationMs: 47000 },
  { id: 'r-05', authorId: 'u-dilan', minsAgo: 2600, body: 'Tea, tafsir, and the long way home.', soundId: 'snd-03', likes: 96, comments: 0, shares: 3, views: 3100, durationMs: 29000 },
  { id: 'r-06', authorId: 'u-hana', minsAgo: 4000, body: 'Notes on the first page of a usul primer.', soundId: 'snd-02', likes: 58, comments: 0, shares: 2, views: 1700, durationMs: 33000 },
]

interface SoundSeed { id: string; title: string; artist: string; category: string; duration: number; useCount: number; minsAgo: number; uploaderId: string }

const SOUND_SEEDS: SoundSeed[] = [
  { id: 'snd-01', title: 'Reed Flute at First Light', artist: 'Baran Ensemble', category: 'PLATFORM_MUSIC', duration: 46, useCount: 1284, minsAgo: 43200, uploaderId: 'u-dilan' },
  { id: 'snd-02', title: 'Evening Nasheed', artist: 'Al-Noor Voices', category: 'NASHEED', duration: 62, useCount: 940, minsAgo: 40000, uploaderId: 'u-yusuf' },
  { id: 'snd-03', title: 'Rain on Stone Courtyard', artist: 'Field Recordings', category: 'NATURE', duration: 30, useCount: 410, minsAgo: 36000, uploaderId: 'u-omar' },
  { id: 'snd-04', title: 'Surah al-Rahman, opening', artist: 'Qari Ahmad', category: 'QURAN_RECITATION', duration: 75, useCount: 2210, minsAgo: 30000, uploaderId: 'u-yusuf' },
  { id: 'snd-05', title: 'Lecture on Maxims (clip)', artist: 'Amina Tahir', category: 'LECTURE_CLIP', duration: 58, useCount: 133, minsAgo: 12000, uploaderId: 'u-amina' },
  { id: 'snd-06', title: 'Original Sound', artist: 'Omar Hadi', category: 'ORIGINAL', duration: 21, useCount: 12, minsAgo: 6000, uploaderId: 'u-omar' },
]

const COMMENT_SEEDS: Record<string, { id: string; authorId: string; minsAgo: number; body: string; likes: number; replies?: { id: string; authorId: string; minsAgo: number; body: string }[] }[]> = {
  'p-1': [
    { id: 'c-1', authorId: 'u-amina', minsAgo: 44, body: 'Is the third hand contemporary with the copy, or later? The ink looks browner.', likes: 6, replies: [{ id: 'cr-1', authorId: 'u-yusuf', minsAgo: 30, body: 'Later, I think. It also abbreviates "qultu" differently.' }] },
    { id: 'c-2', authorId: 'u-zeynep', minsAgo: 36, body: 'Could you post the multispectral scan when you have it?', likes: 2 },
    { id: 'c-3', authorId: 'u-omar', minsAgo: 20, body: 'Beautiful light on that erasure.', likes: 1 },
  ],
  'p-2': [
    { id: 'c-4', authorId: 'u-karwan', minsAgo: 60, body: 'Worth pairing with the section on mursal reports.', likes: 9 },
    { id: 'c-5', authorId: 'u-hana', minsAgo: 50, body: 'This distinction finally clicked for me, thank you.', likes: 3 },
  ],
  'p-3': [{ id: 'c-6', authorId: 'u-yusuf', minsAgo: 100, body: 'Three hands for one dispute suggests three clerks or three copies.', likes: 4 }],
  'r-01': [
    { id: 'c-7', authorId: 'u-hana', minsAgo: 80, body: 'Saved this for my study group.', likes: 5 },
    { id: 'c-8', authorId: 'u-karwan', minsAgo: 70, body: 'The one-minute cut is remarkably clear.', likes: 2 },
  ],
}

/* ---------- the world ---------- */

export interface SavedEntry { savedAt: string; collection: string | null }

export interface FriendSuggestionSeed { candidateId: string; reason: string; score: number }

export interface PostsWorld {
  /** Every post, reel included. */
  posts: Map<string, Post>
  /** postId → top-level comments, newest first. */
  comments: Map<string, PostComment[]>
  /** commentId → replies, oldest first. */
  replies: Map<string, PostComment[]>
  commentPost: Map<string, string>
  /** viewer's saved posts. */
  saved: Map<string, SavedEntry>
  shares: Map<string, ShareRecord[]>
  media: Map<string, PostMediaRow[]>
  research: ResearchFeedItem[]
  questions: QuestionFeedItem[]
  sounds: Map<string, Sound>
  reelSound: Map<string, string | null>
  viewed: Set<string>
  /** reelId → seconds watched, newest watch first. */
  watched: { id: string; reelId: string; watchedSeconds: number; at: string }[]
  dismissedSuggestions: Set<string>
  suggestionSeeds: FriendSuggestionSeed[]
  /** Reaction + save toggles inside the current 10s window (bucket of 30). */
  bucket: { startedAt: number; count: number }
  meId: string
  now(): number
  /** Advance the fixed clock by one second and return it. */
  tick(): number
  iso(ms: number): string
  nextId(prefix: string): string
  /** `Post.time` etc. recomputed against the world clock. */
  stamp<T extends { createdAt?: string | null; time?: string }>(row: T): T
  needPost(id: string): Post
  /** Throws RATE_LIMITED (429) when the toggle bucket is exhausted. */
  guardToggle(): void
}

function buildPost(w: { iso(ms: number): string; nowMs: number }, s: PostSeed): Post {
  const createdAt = w.iso(w.nowMs - s.minsAgo * 60000)
  const media = s.image ? [imageMedia(s.id)] : []
  return {
    ...baseFlags(),
    id: s.id, author: s.authorId, _author: authorOf(s.authorId), type: s.type || (s.image ? 'EMBEDDED' : 'TEXT'),
    visibility: 'PUBLIC', status: 'PUBLISHED', time: timeAgoFrom(createdAt, w.nowMs), body: s.body,
    location: s.location || null, media, sharedPostId: s.sharedPostId || null,
    likes: s.likes, comments: s.comments, shares: s.shares, views: s.views, saves: s.saves,
    liked: !!s.liked, saved: !!s.saved, myReaction: s.liked ? 'LIKE' : null, createdAt,
    source: 'FOLLOWING', rankScore: null, kind: 'POST',
  }
}

function baseFlags() {
  return {
    videoUrl: null, videoHlsUrl: null, audioUrl: null, soundUrl: null, soundName: '', overlayUrl: null, voiceoverUrl: null,
    savedAt: null, savedCollectionName: null, commentPreview: [] as any[],
  }
}

export function createPostsWorld(): PostsWorld {
  let clock = MOCK_NOW
  let seq = 100
  const iso = (ms: number) => new Date(ms).toISOString()
  const ctx = { iso, nowMs: MOCK_NOW }

  const posts = new Map<string, Post>()
  for (const s of POST_SEEDS) posts.set(s.id, buildPost(ctx, s))

  const sounds = new Map<string, Sound>()
  for (const s of SOUND_SEEDS) {
    sounds.set(s.id, {
      id: s.id, title: s.title, artist: s.artist, artistName: s.artist,
      audioUrl: `${MEDIA_HOST}/sounds/${s.id}.mp3`, audioUrlRaw: `/sounds/${s.id}.mp3`,
      cover: `${MEDIA_HOST}/sounds/${s.id}.jpg`, coverArtUrl: `${MEDIA_HOST}/sounds/${s.id}.jpg`,
      duration: s.duration, durationSeconds: s.duration, category: s.category, status: 'APPROVED',
      useCount: null, uploaderId: s.uploaderId, createdAt: iso(MOCK_NOW - s.minsAgo * 60000),
      _useCount: s.useCount,
    })
  }

  const reelSound = new Map<string, string | null>()
  for (const r of REEL_SEEDS) {
    const createdAt = iso(MOCK_NOW - r.minsAgo * 60000)
    const media = [videoMedia(r.id)]
    const snd = r.soundId ? sounds.get(r.soundId) : null
    posts.set(r.id, {
      ...baseFlags(),
      id: r.id, author: r.authorId, _author: authorOf(r.authorId), type: 'REEL', visibility: 'PUBLIC', status: 'PUBLISHED',
      time: timeAgoFrom(createdAt, MOCK_NOW), body: r.body, location: null, media,
      videoUrl: media[0].url!, videoHlsUrl: media[0].variants!.hls,
      soundUrl: snd ? snd.audioUrl : null, soundName: snd ? snd.title : '',
      sharedPostId: null, likes: r.likes, comments: r.comments, shares: r.shares, views: r.views, saves: 0,
      liked: false, saved: false, myReaction: null, createdAt, source: 'FOLLOWING', rankScore: null, kind: 'POST',
      durationMs: r.durationMs, viewerFollows: r.authorId !== 'u-hana',
    })
    reelSound.set(r.id, r.soundId)
  }

  const comments = new Map<string, PostComment[]>()
  const replies = new Map<string, PostComment[]>()
  const commentPost = new Map<string, string>()
  const mkComment = (c: { id: string; authorId: string; minsAgo: number; body: string; likes?: number }, parent: string | null): PostComment => {
    const createdAt = iso(MOCK_NOW - c.minsAgo * 60000)
    return {
      id: c.id, author: c.authorId, _author: authorOf(c.authorId), body: c.body, time: timeAgoFrom(createdAt, MOCK_NOW),
      likes: c.likes || 0, liked: false, replyCount: 0, parentCommentId: parent, replyToCommentId: null,
      replyToUserId: null, _replyToHandle: null, edited: false, mediaUrl: null, mediaType: null, mediaThumbnailUrl: null, createdAt,
    }
  }
  for (const [postId, list] of Object.entries(COMMENT_SEEDS)) {
    const rows = list.map(c => {
      const row = mkComment(c, null)
      commentPost.set(c.id, postId)
      const kids = (c.replies || []).map(r => { commentPost.set(r.id, postId); return mkComment(r, c.id) })
      if (kids.length) { replies.set(c.id, kids); row.replyCount = kids.length }
      return row
    })
    comments.set(postId, rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))))
  }

  const saved = new Map<string, SavedEntry>()
  for (const p of posts.values()) {
    if (p.saved) saved.set(p.id, { savedAt: iso(MOCK_NOW - 120 * 60000), collection: 'Teaching' })
  }

  const research: ResearchFeedItem[] = [
    { kind: 'RESEARCH', id: 'rs-1', author: 'u-yusuf', _author: authorOf('u-yusuf'), title: 'Isnad criticism and the problem of late attestation', cover: 'radial-gradient(120% 100% at 30% 10%,#1f4e7e,#00172f)', hasCover: false, time: '3h', createdAt: iso(MOCK_NOW - 180 * 60000), source: 'FOLLOWING', rankScore: null },
    { kind: 'RESEARCH', id: 'rs-2', author: 'u-zeynep', _author: authorOf('u-zeynep'), title: 'Court registers as legal archives: Diyarbakir, 1840', cover: 'radial-gradient(120% 100% at 30% 10%,#1f4e7e,#00172f)', hasCover: false, time: '1d', createdAt: iso(MOCK_NOW - 1500 * 60000), source: 'EXPLORE', rankScore: null },
  ]
  const questions: QuestionFeedItem[] = [
    { kind: 'QUESTION', id: 'q-1', author: 'u-hana', _author: authorOf('u-hana'), title: 'How do I tell a gloss from the main text in a damaged manuscript?', time: '5h', createdAt: iso(MOCK_NOW - 300 * 60000), source: 'FOLLOWING', rankScore: null },
    { kind: 'QUESTION', id: 'q-2', author: 'u-dilan', _author: authorOf('u-dilan'), title: 'Is there a good introduction to the principles of jurisprudence in Kurdish?', time: '2d', createdAt: iso(MOCK_NOW - 2900 * 60000), source: 'EXPLORE', rankScore: null },
  ]

  const world: PostsWorld = {
    posts, comments, replies, commentPost, saved, sounds, reelSound, research, questions,
    shares: new Map(), media: new Map(), viewed: new Set(), watched: [],
    dismissedSuggestions: new Set(),
    suggestionSeeds: [
      { candidateId: 'u-omar', reason: '3 mutual follows', score: 8.4 },
      { candidateId: 'u-dilan', reason: '2 mutual follows · in your contacts', score: 6.1 },
      { candidateId: 'u-nadir', reason: 'Studies the same topics', score: 3.2 },
    ],
    bucket: { startedAt: 0, count: 0 },
    meId: MOCK_ME_ID,
    now: () => clock,
    tick: () => { clock += 1000; return clock },
    iso,
    nextId: prefix => `${prefix}-${(seq++).toString(36)}`,
    stamp(row) {
      if (row.createdAt) row.time = timeAgoFrom(row.createdAt, clock)
      return row
    },
    needPost(id) {
      const p = posts.get(String(id))
      if (!p) throw apiError(404, 'POST_NOT_FOUND', 'That post is no longer available.')
      return p
    },
    guardToggle() {
      const t = Date.now()
      const b = world.bucket
      if (t - b.startedAt > 10000) { b.startedAt = t; b.count = 0 }
      b.count += 1
      if (b.count > 30) {
        throw apiError(429, 'RATE_LIMITED', 'You are doing that too fast. Try again in a moment.', { details: { retryAfterSeconds: 10 } })
      }
    },
  }
  return world
}

/** A single 1-page window over `rows` (already ordered). Cursor is the last row's `createdAt`. */
export function pageByCreatedAt<T extends { createdAt?: string | null }>(rows: T[], cursor: string | null | undefined, size = 20): T[] {
  const start = cursor ? rows.filter(r => String(r.createdAt) < String(cursor)) : rows
  return start.slice(0, size)
}

/** Read a field out of an RN FormData (or a plain object) without trusting its API surface. */
export function formField(fd: any, key: string): string | null {
  try {
    if (fd && typeof fd.get === 'function') {
      const v = fd.get(key)
      return v == null ? null : String(v)
    }
    const parts: any[] = typeof fd?.getParts === 'function' ? fd.getParts() : []
    const hit = parts.find(p => p?.fieldName === key && p.string != null)
    if (hit) return String(hit.string)
    return fd && fd[key] != null ? String(fd[key]) : null
  } catch {
    return null
  }
}

/** The uploaded file parts of an RN FormData (`files[]` for posts, `media` for stories). */
export function formFiles(fd: any, key: string): { uri?: string; type?: string; name?: string }[] {
  try {
    if (fd && typeof fd.getAll === 'function') {
      return fd.getAll(key).filter((v: any) => v && typeof v === 'object')
    }
    const parts: any[] = typeof fd?.getParts === 'function' ? fd.getParts() : []
    return parts.filter(p => p?.fieldName === key && p.uri).map(p => ({ uri: p.uri, type: p.type, name: p.name }))
  } catch {
    return []
  }
}

export function mediaFromFiles(files: { uri?: string; type?: string; name?: string }[], idPrefix: string): PostMedia[] {
  return files.map((f, i) => {
    const isVideo = /^video\//.test(String(f.type || ''))
    const url = f.uri || `${MEDIA_HOST}/uploads/${idPrefix}-${i}`
    return isVideo
      ? { type: 'VIDEO', url, poster: null, label: 'video', bg: 'linear-gradient(160deg,#1a2836,#0b131d)', ratio: '16/10', variants: null }
      : { type: 'IMAGE', url, label: 'image', bg: `center/cover no-repeat url("${url}")`, ratio: '16/10', variants: null }
  })
}

/** The mixed home stream, newest first: every non-reel post plus the research / question cards. */
export function mixedStream(world: PostsWorld, hidden?: Set<string>): (Post | ResearchFeedItem | QuestionFeedItem)[] {
  const rows: (Post | ResearchFeedItem | QuestionFeedItem)[] = [
    ...[...world.posts.values()].filter(p => p.type !== 'REEL'),
    ...world.research,
    ...world.questions,
  ].filter(r => !hidden?.has(r.id))
  rows.forEach(r => world.stamp(r))
  return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

/** Opaque offset cursor for the ranked feeds ("o:<n>"). */
export function pageByOffset<T>(rows: T[], cursor: string | null | undefined, size: number): { items: T[]; nextCursor: string | null } {
  const from = cursor && /^o:\d+$/.test(cursor) ? Number(cursor.slice(2)) : 0
  const items = rows.slice(from, from + size)
  return { items, nextCursor: from + size < rows.length ? `o:${from + size}` : null }
}
