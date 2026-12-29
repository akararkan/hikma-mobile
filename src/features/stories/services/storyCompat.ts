/* =========================================================
   storyCompat — talk to the new story endpoints when the backend has them,
   and to the old ones when it does not.

   The backend contract (docs/stories/STORY_PLAYBACK.md) adds a tray list, a
   per-author playback payload, batched seen receipts, reactions and replies.
   A server that predates it answers 404/405/501; the app must then behave
   exactly as before. Each capability is probed once, remembered for the
   session, and never retried on every frame.
   ========================================================= */
import { api, assetUrl } from '@/shared/api'
import { createBatcher, type Batcher } from '@/features/stories/lib/storyPlayback'

/** The shape every story component already speaks (structurally the same as StoryRow). */
export interface PlaybackFrame {
  storyId: string
  authorId: string
  createdAt: string
  storyType: string
  visibility?: string
  mediaUrl?: string | null
  thumbnailUrl?: string | null
  textContent?: string | null
  expiresAt?: string | null
  moderationStatus?: string | null
  variants?: Record<string, string> | null
  thumbhash?: string | null
  blurhash?: string | null
}

type Cap = boolean | null
const caps: Record<'seen' | 'playback' | 'tray' | 'reply' | 'react', Cap> = {
  seen: null, playback: null, tray: null, reply: null, react: null,
}

const unsupported = (e: any) => [404, 405, 501].includes(Number(e?.status))

/* ---------------------------------------------------------------- seen receipts */

async function sendSeen(ids: string[]) {
  if (!ids.length) return
  if (caps.seen !== false) {
    try {
      await api.stories.seen(ids.slice(0, 50))
      caps.seen = true
      return
    } catch (e: any) {
      if (!unsupported(e)) return          // a transient failure: the ring is local anyway
      caps.seen = false
    }
  }
  /* The old endpoint, one story at a time. */
  await Promise.allSettled(ids.map(id => api.stories.recordView(id)))
}

let batcher: Batcher | null = null
/** Queue a seen receipt (de-duplicated, ~1.5 s debounce). */
export function reportSeen(storyId: string) {
  if (!batcher) batcher = createBatcher({ send: ids => { void sendSeen(ids) }, delayMs: 1500 })
  batcher.add(String(storyId))
}
/** Send what is queued now — the viewer is closing. */
export function flushSeen() { batcher?.flush() }

/* ---------------------------------------------------------------- playback payload */

export interface PlaybackResult {
  frames: PlaybackFrame[]
  /** Server-side seen flags by story id (empty on an older backend). */
  serverSeen: Set<string>
  firstUnseenIndex: number | null
  nextAuthorId: string | null
  prevAuthorId: string | null
  /** Urls worth warming: the next items of this author and the first of the next. */
  preload: { posters: string[] }
  author: any | null
  fromServer: boolean
}

/** One playback item → the row shape every story component already speaks. */
function rowOf(it: any): PlaybackFrame {
  const m = it?.media || {}
  const isVideo = String(it?.type || it?.storyType || '').toUpperCase() === 'VIDEO'
  return {
    storyId: String(it.id),
    authorId: String(it.authorId),
    createdAt: it.createdAt,
    storyType: it.storyType || it.type,
    visibility: it.visibility,
    mediaUrl: m.hlsUrl && isVideo ? m.hlsUrl : (m.url || null),
    thumbnailUrl: m.posterUrl || m.variants?.thumb || null,
    textContent: it.text ?? null,
    expiresAt: it.expiresAt ?? null,
    moderationStatus: it.moderation && it.moderation !== 'APPROVED' ? it.moderation : null,
    variants: m.variants || null,
    thumbhash: m.thumbhash ?? null,
    blurhash: m.blurHash ?? null,
  }
}

/**
 * Everything the viewer needs for one author. Falls back to the old
 * `by-author` read (frames only) on a backend without the payload.
 */
export async function loadPlayback(authorId: string): Promise<PlaybackResult> {
  if (caps.playback !== false) {
    try {
      const r: any = await api.stories.playback(authorId)
      if (r && Array.isArray(r.items)) {
        caps.playback = true
        const items = r.items as any[]
        const abs = (u?: string | null) => (u ? assetUrl(u) : '')
        const posters = [
          ...(r.preload?.nextItems || []),
          ...(r.preload?.nextAuthor || []),
        ].map((p: any) => abs(p.posterUrl || (p.kind === 'IMAGE' ? p.url : ''))).filter(Boolean)
        return {
          frames: items.map(rowOf),
          serverSeen: new Set(items.filter(i => i.seen).map(i => String(i.id))),
          firstUnseenIndex: typeof r.firstUnseenIndex === 'number' ? r.firstUnseenIndex : null,
          nextAuthorId: r.nextAuthorId ? String(r.nextAuthorId) : null,
          prevAuthorId: r.prevAuthorId ? String(r.prevAuthorId) : null,
          preload: { posters },
          author: r.author || null,
          fromServer: true,
        }
      }
    } catch (e: any) {
      if (!unsupported(e)) throw e
      caps.playback = false
    }
  }
  const rows: PlaybackFrame[] = (await api.stories.byAuthor(authorId)) || []
  return { frames: rows, serverSeen: new Set(), firstUnseenIndex: null, nextAuthorId: null, prevAuthorId: null, preload: { posters: [] }, author: null, fromServer: false }
}

/* ---------------------------------------------------------------- the tray list */

export interface ServerTrayItem {
  authorId: string
  hasUnseen: boolean
  unseenCount: number
  firstUnseenStoryId: string | null
  closeFriends: boolean
}

/** The server's tray, keyed by author — or null on a backend without it. */
export async function loadServerTray(): Promise<Map<string, ServerTrayItem> | null> {
  if (caps.tray === false) return null
  try {
    const r: any = await api.stories.tray()
    if (!r || !Array.isArray(r.items)) return null
    caps.tray = true
    const m = new Map<string, ServerTrayItem>()
    for (const it of r.items) {
      if (it.self) continue
      m.set(String(it.authorId), {
        authorId: String(it.authorId),
        hasUnseen: !!it.hasUnseen,
        unseenCount: Number(it.unseenCount) || 0,
        firstUnseenStoryId: it.firstUnseenStoryId ? String(it.firstUnseenStoryId) : null,
        closeFriends: !!it.closeFriends,
      })
    }
    return m
  } catch (e: any) {
    if (unsupported(e)) caps.tray = false
    return null
  }
}

/* ---------------------------------------------------------------- reactions and replies */

export const REACTION_OF: Record<string, string> = {
  '❤️': 'HEART', '😂': 'LAUGH', '😮': 'WOW', '😢': 'SAD', '👏': 'CLAP', '🔥': 'FIRE',
}

/**
 * Send a reaction. Returns true when the server took it as a story reaction;
 * false means "use the direct-message fallback" (an older backend).
 */
export async function sendReaction(storyId: string, emoji: string): Promise<boolean> {
  const name = REACTION_OF[emoji]
  if (!name || caps.react === false) return false
  try {
    await api.stories.react(storyId, name)
    caps.react = true
    return true
  } catch (e: any) {
    if (unsupported(e)) { caps.react = false; return false }
    throw e
  }
}

/** Send a reply. true = delivered through the story-reply endpoint; false = fall back to a DM. */
export async function sendReply(storyId: string, text: string, nonce: string): Promise<boolean> {
  if (caps.reply === false) return false
  try {
    await api.stories.reply(storyId, { text, clientNonce: nonce })
    caps.reply = true
    return true
  } catch (e: any) {
    if (unsupported(e)) { caps.reply = false; return false }
    throw e
  }
}
