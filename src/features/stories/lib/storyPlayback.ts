/* =========================================================
   storyPlayback — the rules of "play a story", with no React in them.

   Facebook, Instagram and TikTok all converged on the same
   grammar, and every rule of it lives here as a pure function
   so it can be tested without a phone:

     · segmented bars; the active one runs for the frame's length
       (still / text 5 s, video = its real length, capped at 60 s)
     · tap the far side = next, tap the near edge = previous
       (mirrored in right-to-left)
     · press and hold = pause (a tap is shorter than the hold)
     · buffering / sheet / keyboard / background / screen reader =
       the clock is FROZEN, never reset
     · an author's last frame ends → the next author WITH UNSEEN
       stories, and after the last one the viewer closes
     · "previous" on the first frame restarts it if it has been
       playing a while, otherwise goes to the previous author
     · a frame counts as seen once it has played a second or been
       advanced past; the ring goes grey when every frame is seen
     · seen receipts are batched and de-duplicated

   Nothing here imports the app (no '@/...'), so `node --test`
   runs it as-is.
   ========================================================= */

/* ---------------------------------------------------------------- constants */

/** A photo, a text card or a shared-post card holds for five seconds. */
export const STILL_MS = 5000
/** Until a player reports its length, assume a middling clip. */
export const VIDEO_FALLBACK_MS = 15000
export const VIDEO_MIN_MS = 1000
/** Stories are capped at a minute (the create flow's limit). */
export const VIDEO_MAX_MS = 60000
/** A touch shorter than this is a tap; at least this long is a hold. */
export const HOLD_MS = 180
/** A second of play counts as "seen". */
export const SEEN_MIN_PLAY_MS = 1000
/** Past this much play, "previous" restarts the frame instead of leaving it. */
export const RESTART_AFTER_MS = 1000
/** The near edge (a fraction of the width) that means "previous". */
export const PREV_ZONE = 0.3
/** The middle band where a double tap is a heart (not navigation). */
export const HEART_BAND: readonly [number, number] = [0.3, 0.7]
/** A frame that has not become ready by now is skipped, with a message. */
export const READY_TIMEOUT_MS = 10000

/* ---------------------------------------------------------------- durations */

export function clampVideoMs(seconds?: number | null): number {
  const ms = Number(seconds) * 1000
  if (!Number.isFinite(ms) || ms <= 0) return VIDEO_FALLBACK_MS
  return Math.min(VIDEO_MAX_MS, Math.max(VIDEO_MIN_MS, ms))
}

export interface FrameLike { storyId?: string | null; storyType?: string | null; expiresAt?: string | null; createdAt?: string | null }

export const isVideo = (f?: FrameLike | null) => String(f?.storyType || '').toUpperCase() === 'VIDEO'

/** How long the active bar takes to fill. */
export function frameDurationMs(frame: FrameLike | null | undefined, videoMs?: number | null): number {
  if (!frame) return STILL_MS
  if (isVideo(frame)) return videoMs != null && videoMs > 0 ? Math.min(VIDEO_MAX_MS, Math.max(VIDEO_MIN_MS, videoMs)) : VIDEO_FALLBACK_MS
  return STILL_MS
}

/* ---------------------------------------------------------------- the clock */

/** Everything that can stop the bar. Any one of them freezes it. */
export interface Gates {
  /** The deck is being dragged (dismiss / swipe between authors). */
  dragging?: boolean
  /** A finger is held on the frame. */
  holding?: boolean
  /** An AppSheet is open over the story. */
  sheet?: boolean
  /** The reply field has the keyboard. */
  reply?: boolean
  /** The app is not in the foreground. */
  background?: boolean
  /** A screen reader is running (WCAG 2.2.2: auto-advance must be pausable). */
  screenReader?: boolean
  /** The frame's media is not ready to show (image decoding, video buffering). */
  buffering?: boolean
  /** This page is not the one on stage. */
  inactive?: boolean
  /** There is no frame. */
  empty?: boolean
}

export function isFrozen(g: Gates): boolean {
  return !!(g.dragging || g.holding || g.sheet || g.reply || g.background || g.screenReader || g.buffering || g.inactive || g.empty)
}

/** Time left on the bar, never less than a beat so a finished bar still fires. */
export function remainingMs(durationMs: number, progress: number, floor = 120): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  return Math.max(floor, durationMs * (1 - p))
}

/** Press-and-hold: a touch counts as a hold only once it is `HOLD_MS` long. */
export const isHold = (pressedMs: number) => pressedMs >= HOLD_MS

/**
 * A tiny deterministic model of the bar, for tests and for reasoning:
 * advance `dtMs` of wall time with these gates; returns the new progress.
 * (The app drives the real bar with a UI-thread animation; this is the same
 * rule written as arithmetic.)
 */
export function stepProgress(progress: number, dtMs: number, durationMs: number, gates: Gates): number {
  if (isFrozen(gates) || durationMs <= 0) return progress
  return Math.min(1, progress + dtMs / durationMs)
}

/* ---------------------------------------------------------------- tap zones */

export type TapResult = 'prev' | 'next'

/**
 * Which way does a tap at `x` go? The near edge (left in LTR, RIGHT in RTL —
 * where reading starts) is "previous"; everything else is "next".
 */
export function resolveTap(x: number, width: number, rtl: boolean): TapResult {
  if (!(width > 0)) return 'next'
  const f = Math.min(1, Math.max(0, x / width))
  const fromStart = rtl ? 1 - f : f
  return fromStart < PREV_ZONE ? 'prev' : 'next'
}

/** A double tap in the middle band is a heart; at the edges it is navigation. */
export function isHeartBand(x: number, width: number): boolean {
  if (!(width > 0)) return false
  const f = x / width
  return f > HEART_BAND[0] && f < HEART_BAND[1]
}

/* ---------------------------------------------------------------- the deck */

export interface Pos { author: number; frame: number }

export interface DeckCtx {
  /** How many authors the deck holds. */
  authors: number
  /** How many frames author `a` has (0 if not loaded yet). */
  frames: (a: number) => number
  /** Has author `a` got frames the viewer has not seen? */
  unseen: (a: number) => boolean
  /** Opened from the tray (a deck of authors) or from one profile (just one). */
  mode: 'tray' | 'single'
}

export type Move =
  | { kind: 'frame'; pos: Pos }
  | { kind: 'author'; pos: Pos; dir: 1 | -1 }
  | { kind: 'restart'; pos: Pos }
  | { kind: 'close' }

/**
 * Go forward. `auto` is true when the bar ran out (FINISHING): the next author
 * WITH UNSEEN stories, else close. A tap (`auto` false) on an author's last
 * frame goes to the very next author, and closes after the last.
 */
export function advance(pos: Pos, ctx: DeckCtx, auto: boolean): Move {
  const count = ctx.frames(pos.author)
  if (pos.frame + 1 < count) return { kind: 'frame', pos: { author: pos.author, frame: pos.frame + 1 } }
  if (ctx.mode === 'single') return { kind: 'close' }
  for (let a = pos.author + 1; a < ctx.authors; a++) {
    if (!auto || ctx.unseen(a)) return { kind: 'author', pos: { author: a, frame: 0 }, dir: 1 }
  }
  return { kind: 'close' }
}

/**
 * Go back. `playedMs` is how long the current frame has played: on the FIRST
 * frame, more than `RESTART_AFTER_MS` of play restarts it (the way a music
 * player's "previous" restarts a track) and otherwise it leaves for the
 * previous author, landing on their LAST frame.
 */
export function retreat(pos: Pos, ctx: DeckCtx, playedMs: number): Move {
  if (pos.frame > 0) return { kind: 'frame', pos: { author: pos.author, frame: pos.frame - 1 } }
  if (playedMs > RESTART_AFTER_MS) return { kind: 'restart', pos }
  if (ctx.mode === 'tray' && pos.author > 0) {
    const prev = pos.author - 1
    return { kind: 'author', pos: { author: prev, frame: Math.max(0, ctx.frames(prev) - 1) }, dir: -1 }
  }
  return { kind: 'restart', pos }
}

/* ---------------------------------------------------------------- seen */

/** Where a story starts: the first frame you have not seen, else the first. */
export function firstUnseenIndex(frames: readonly { storyId?: string | null }[], seen: ReadonlySet<string>): number {
  const i = frames.findIndex(f => !seen.has(String(f.storyId)))
  return i < 0 ? 0 : i
}

export function allSeen(frames: readonly { storyId?: string | null }[], seen: ReadonlySet<string>): boolean {
  return frames.length > 0 && frames.every(f => seen.has(String(f.storyId)))
}

/** A frame is seen once it has played a second, or been advanced past. */
export function countsAsSeen(playedMs: number, advancedPast = false): boolean {
  return advancedPast || playedMs >= SEEN_MIN_PLAY_MS
}

/** Drop frames that have expired (a story that ran out mid-view). */
export function liveFrames<T extends FrameLike>(frames: readonly T[], now = Date.now()): T[] {
  return frames.filter(f => {
    const at = f.expiresAt ? Date.parse(f.expiresAt) : NaN
    return !(Number.isFinite(at) && at <= now)
  })
}

/* ---------------------------------------------------------------- receipts */

export interface Batcher {
  /** Queue an id; a duplicate (queued or already sent) is ignored. Returns true if it was new. */
  add(id: string): boolean
  /** Send everything queued now. */
  flush(): void
  /** How many are waiting. */
  pending(): number
}

/**
 * Seen receipts: de-duplicated, held for `delayMs` so a quick run of frames is
 * one request, and flushed on demand (closing the viewer). `schedule` / `cancel`
 * are injectable so tests do not need real timers.
 */
export function createBatcher(opts: {
  send: (ids: string[]) => void
  delayMs?: number
  schedule?: (fn: () => void, ms: number) => unknown
  cancel?: (h: unknown) => void
}): Batcher {
  const delay = opts.delayMs ?? 1500
  const schedule = opts.schedule ?? ((fn, ms) => setTimeout(fn, ms))
  const cancel = opts.cancel ?? (h => clearTimeout(h as ReturnType<typeof setTimeout>))
  const sent = new Set<string>()
  let queue: string[] = []
  let handle: unknown = null
  const flush = () => {
    if (handle != null) { cancel(handle); handle = null }
    if (!queue.length) return
    const ids = queue
    queue = []
    opts.send(ids)
  }
  return {
    add(id) {
      const k = String(id)
      if (!k || sent.has(k)) return false
      sent.add(k)
      queue.push(k)
      if (handle == null) handle = schedule(() => { handle = null; flush() }, delay)
      return true
    },
    flush,
    pending: () => queue.length,
  }
}

/* ---------------------------------------------------------------- text */

const LRI = '⁦'
const PDI = '⁩'

/** `@handle` as one left-to-right isolated run, so the '@' stays attached in RTL. */
export function isolateHandle(raw: string | null | undefined): string {
  const h = String(raw || '').replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '')
  return h ? `${LRI}@${h}${PDI}` : ''
}

/** The bar's spoken label. */
export const barLabel = (index: number, count: number) => `Story ${Math.max(0, index) + 1} of ${Math.max(1, count)}`
