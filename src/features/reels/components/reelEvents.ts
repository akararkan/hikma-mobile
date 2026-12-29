/* =========================================================
   Reel events — what the viewer DID, sent to the Reels engine.

   The engine learns within minutes from watch behaviour, so every
   reel shown reports the raw observations of §14.11:

     reel_impression    visible for at least 1s
     reel_view_start    first frame played (autoplay / manual, muted)
     reel_view_progress 25 / 50 / 75 / 100 %
     reel_loop          every finished loop
     reel_view_end      watchMs / durationMs / exitReason
     reel_interaction   like, save, share, follow, sound on/off
     reel_feedback      not interested, show fewer
     reel_stall         telemetry only — never preference

   Only RAW numbers are sent. Whether a view was qualified, a fast
   skip or a completion is decided on the server from watchMs and
   durationMs — a client's word is never taken for it.

   Events are buffered and flushed every ~5s, at 20 queued, when
   the app backgrounds and when the pager closes. Every failure is
   swallowed (a lost event costs a signal, never playback) and each
   batch is retried once. Nothing here is ever awaited by the UI.
   ========================================================= */
import * as Crypto from '@/shared/device/crypto'
import { api } from '@/shared/api'
import { reportSearchViewEnd } from '@/features/search/hooks/searchFeedbackSink'

const FLUSH_MS = 5000
const FLUSH_AT = 20
const MAX_BATCH = 50
const MAX_QUEUE = 400
/* Stall reporting window: shorter is noise, longer is the user having left. */
const STALL_MIN_MS = 250
const STALL_MAX_MS = 60_000

type Ev = Record<string, any>

let enabled = false
let sessionId: string | null = null
let batchId: string | null = null
const queue: Ev[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let flushing = false
/* Events already retried once — a WeakSet keeps the marker off the wire. */
const retried = new WeakSet<object>()

export function configureReelEvents(o: { enabled?: boolean; sessionId?: string | null; batchId?: string | null }) {
  if (o.enabled !== undefined) enabled = o.enabled
  if (o.sessionId !== undefined) sessionId = o.sessionId
  if (o.batchId !== undefined) batchId = o.batchId
}

function push(reelId: string, type: string, extra: Ev = {}) {
  if (!enabled || !reelId) return
  if (queue.length >= MAX_QUEUE) queue.shift()
  queue.push({
    eventId: Crypto.randomUUID(),
    type,
    reelId,
    sessionId,
    feedRequestId: batchId,
    at: new Date().toISOString(),
    ...extra,
  })
  if (queue.length >= FLUSH_AT) void flushReelEvents()
  else if (!timer) timer = setTimeout(() => { void flushReelEvents() }, FLUSH_MS)
}

export async function flushReelEvents(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (flushing || !queue.length) return
  flushing = true
  try {
    const taken = queue.splice(0, queue.length)
    const byReel = new Map<string, Ev[]>()
    for (const e of taken) {
      const l = byReel.get(e.reelId) ?? []
      l.push(e)
      byReel.set(e.reelId, l)
    }
    for (const [reelId, events] of byReel) {
      for (let i = 0; i < events.length; i += MAX_BATCH) {
        const chunk = events.slice(i, i + MAX_BATCH)
        try {
          await api.reels.sendEvents(reelId, chunk)
        } catch {
          /* One retry, once per event: the eventId makes it idempotent, so a
             request that actually landed is not counted twice. */
          for (const e of chunk) {
            if (retried.has(e)) continue
            retried.add(e)
            queue.push(e)
          }
        }
      }
    }
  } finally {
    flushing = false
    if (queue.length && !timer) timer = setTimeout(() => { void flushReelEvents() }, FLUSH_MS)
  }
}

/* ---------------------------------------------------------
   Lane 2 — the Reels VIEWER events (backend REELS_VIEWER.md §3,
   spec §9.3): impression, view_start (with time-to-first-frame),
   view_3s, view_50_percent, completion, replay, pause,
   mute_toggle, like/unlike, comment_open/post, share_open/target,
   save/unsave, follow, profile_open, sound_open, tag_open,
   not_interested, report_open/submit, scrub, speed_change,
   quality_change, error. One batch may mix reels. No personal
   details — ids, types, timings and a short `value` only.

   NO DOUBLE COUNTING. The server maps impression / view_3s /
   view_50_percent / completion / replay / like / comment_post /
   share_target / save / follow / not_interested / report_submit
   onto the SAME engine events lane 1 already sends (backend
   REELS_VIEWER.md §3) — so lane 2 carries only what lane 1 does
   not: the metric-only UI events, playback `error`, a
   share_target that lane 1 never saw (chat / link / story), and
   `view_start`, which MOVES here (with ttffMs) whenever this lane
   is up. An older server answers 404/405: the lane switches
   itself off for the session and lane 1 carries view_start again.
   --------------------------------------------------------- */

export type ViewerEventType =
  | 'impression' | 'view_start' | 'view_3s' | 'view_50_percent' | 'completion' | 'replay' | 'pause'
  | 'mute_toggle' | 'like' | 'unlike' | 'comment_open' | 'comment_post' | 'share_open' | 'share_target'
  | 'save' | 'unsave' | 'follow' | 'profile_open' | 'sound_open' | 'tag_open' | 'not_interested'
  | 'report_open' | 'report_submit' | 'scrub' | 'speed_change' | 'quality_change' | 'error'

const vQueue: Ev[] = []
let vTimer: ReturnType<typeof setTimeout> | null = null
let vFlushing = false
let vLaneOff = false

function vPush(reelId: string, type: ViewerEventType, extra: Ev = {}) {
  if (!enabled || vLaneOff || !reelId) return
  if (vQueue.length >= MAX_QUEUE) vQueue.shift()
  vQueue.push({ eventId: Crypto.randomUUID(), type, reelId, sessionId, at: new Date().toISOString(), ...extra })
  if (vQueue.length >= FLUSH_AT) void flushViewerEvents()
  else if (!vTimer) vTimer = setTimeout(() => { void flushViewerEvents() }, FLUSH_MS)
}

export async function flushViewerEvents(): Promise<void> {
  if (vTimer) { clearTimeout(vTimer); vTimer = null }
  if (vFlushing || !vQueue.length || vLaneOff) return
  vFlushing = true
  try {
    while (vQueue.length) {
      const chunk = vQueue.splice(0, MAX_BATCH)
      try {
        await api.reels.sendViewerEvents(chunk)
      } catch (e: any) {
        const status = e?.status ?? e?.httpStatus
        if (status === 404 || status === 405 || status === 501) { vLaneOff = true; vQueue.length = 0; return }
        for (const ev of chunk) {
          if (retried.has(ev)) continue
          retried.add(ev)
          vQueue.push(ev)
        }
        break
      }
    }
  } finally {
    vFlushing = false
    if (vQueue.length && !vTimer && !vLaneOff) vTimer = setTimeout(() => { void flushViewerEvents() }, FLUSH_MS)
  }
}

/** Free the server-side session (leaving the pager). Fire-and-forget. */
export function endReelSession() {
  const id = sessionId
  void flushViewerEvents()
  void flushReelEvents().finally(() => {
    if (id && enabled) api.reels.endSession(id).catch(() => {})
  })
}

/* ---------------------------------------------------------
   The reel on screen. One at a time: the pager opens it when a
   page settles and closes it on a swipe, a tab switch, going to
   the background or leaving.
   --------------------------------------------------------- */

interface Cur {
  id: string
  position: number
  durationMs: number
  watchMs: number
  since: number | null
  marks: Set<number>
  loops: number
  started: boolean
  openedAt: number
  playing: boolean
  muted: boolean
  impression: ReturnType<typeof setTimeout> | null
}

let cur: Cur | null = null
/* Playback state can arrive BEFORE the pager opens the reel (a child's effect
   runs before its parent's), so it is remembered per id and applied on open. */
let desired: { id: string; playing: boolean; muted: boolean } | null = null

function accrue(c: Cur) {
  if (c.since != null) { c.watchMs += Date.now() - c.since; c.since = Date.now() }
}

function applyPlaying(c: Cur, playing: boolean, muted: boolean) {
  c.muted = muted
  if (playing) {
    if (c.since == null) c.since = Date.now()
    if (!c.started) {
      c.started = true
      /* Time to first frame (§10: target ~500 ms) — measured from the page
         settling to the clip really playing. One view_start per view: on the
         viewer lane when it is up (it feeds the ttff timer), else lane 1. */
      const ttffMs = Math.max(0, Date.now() - c.openedAt)
      if (enabled && !vLaneOff) vPush(c.id, 'view_start', { ttffMs, position: c.position, value: muted ? 'muted' : 'sound' })
      else push(c.id, 'reel_view_start', { autoplay: true, muted, position: c.position, ttffMs })
    }
  } else if (c.since != null) {
    accrue(c)
    c.since = null
  }
  c.playing = playing
}

export const reelTelemetry = {
  open(id: string, position: number, durationMs?: number | null) {
    if (cur) reelTelemetry.close('swipe')
    const c: Cur = {
      id, position, durationMs: Math.max(0, Math.round(durationMs || 0)), watchMs: 0, since: null,
      marks: new Set(), loops: 0, started: false, playing: false, muted: true, impression: null,
      openedAt: Date.now(),
    }
    cur = c
    c.impression = setTimeout(() => {
      push(id, 'reel_impression', { position, visiblePct: 100, dwellMs: 1000 })
    }, 1000)
    if (desired && desired.id === id) applyPlaying(c, desired.playing, desired.muted)
  },

  playing(id: string, playing: boolean, muted: boolean) {
    desired = { id, playing, muted }
    if (cur && cur.id === id) applyPlaying(cur, playing, muted)
  },

  tick(id: string, timeSec: number, durationSec: number) {
    const c = cur
    if (!c || c.id !== id || !durationSec) return
    if (!c.durationMs) c.durationMs = Math.round(durationSec * 1000)
    const pct = (timeSec / durationSec) * 100
    for (const mark of [25, 50, 75]) {
      if (pct >= mark && !c.marks.has(mark)) {
        c.marks.add(mark)
        push(id, 'reel_view_progress', { mark, position: c.position })
      }
    }
  },

  /** One finished loop. The first one is also the 100% mark. */
  loop(id: string) {
    const c = cur
    if (!c || c.id !== id) return
    c.loops += 1
    if (!c.marks.has(100)) {
      c.marks.add(100)
      push(id, 'reel_view_progress', { mark: 100, position: c.position })
      /* Played to the end: if a search opened this reel, that is a post-click completion. */
      accrue(c)
      reportSearchViewEnd(id, { completed: true, dwellMs: c.watchMs })
    }
    push(id, 'reel_loop', { loopCount: c.loops, position: c.position })
  },

  interaction(id: string, interaction: 'like' | 'comment' | 'share' | 'save' | 'follow' | 'caption_toggle' | 'sound_on' | 'sound_off') {
    push(id, 'reel_interaction', { interaction, position: cur?.id === id ? cur.position : undefined })
    /* Only the metric-only mute toggle is mirrored — every other interaction
       is a learning event the engine already received above. */
    if (interaction === 'sound_on' || interaction === 'sound_off') {
      vPush(id, 'mute_toggle', { value: interaction === 'sound_on' ? 'unmuted' : 'muted' })
    }
  },

  /** A viewer-only UI event (§9.3) that the engine lane does not carry. */
  ui(id: string, type: ViewerEventType, value?: string | number) {
    vPush(id, type, value == null ? {} : { value: String(value) })
  },

  feedback(id: string, feedback: 'not_interested' | 'hide' | 'show_fewer' | 'report', reason?: string) {
    push(id, 'reel_feedback', { feedback, reason })
    void flushReelEvents()          // an explicit "no" should land at once
    void flushViewerEvents()
  },

  /** Telemetry only — the server keeps stalls out of preference learning. */
  stall(id: string, stallMs: number) {
    /* A sub-quarter-second hiccup is a frame boundary, not a stall. */
    if (!(stallMs >= STALL_MIN_MS)) return
    push(id, 'reel_stall', { stallMs: Math.round(Math.min(stallMs, STALL_MAX_MS)) })
  },

  close(reason: 'swipe' | 'back' | 'tab_switch' | 'app_background' | 'end') {
    const c = cur
    if (!c) return
    cur = null
    if (c.impression) clearTimeout(c.impression)
    accrue(c)
    c.since = null
    /* Consume any search attribution (sends nothing unless it played to the end). */
    reportSearchViewEnd(c.id, {
      completed: c.marks.has(100) || (c.durationMs > 0 && c.watchMs >= c.durationMs * 0.95),
      dwellMs: c.watchMs,
    })
    /* A reel that never played and was never watched is not a view. */
    if (c.watchMs > 0 || c.started) {
      push(c.id, 'reel_view_end', {
        watchMs: Math.round(c.watchMs),
        durationMs: c.durationMs || undefined,
        exitReason: reason,
        loopCount: c.loops,
        position: c.position,
        muted: c.muted,
      })
    }
  },
}
