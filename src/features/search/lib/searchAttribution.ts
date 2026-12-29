/* =========================================================
   Search attribution — "post-click completion" (spec §7.4).

   A click on a search result is remembered here with the query it
   came from. When the viewer that opened (post detail or reel)
   closes, the time actually spent on it — background time
   excluded — decides whether a WATCH_COMPLETE goes back to the
   engine, attributed to that query and position:

     · REEL — the reel played to the end at least once;
     · POST — the reader stayed at least POST_MIN_DWELL_MS.

   Nothing is sent for a short glance: the engine aggregates
   WATCH_COMPLETE per query cluster, and a second CLICK for the
   dwell would double-count click-through.

   Pure: the clock is injected. `node --test`.
   ========================================================= */
import type { FeedbackEvent } from './feedbackQueue'

export const POST_MIN_DWELL_MS = 8000
/** A click older than this no longer belongs to the search that produced it. */
export const ATTRIBUTION_TTL_MS = 30 * 60_000
const MAX_OPEN = 50

interface Open {
  queryId: string
  contentType: 'POST' | 'REEL'
  contentId: string
  position: number
  openedAt: number
  /** Accumulated time the app was not in the foreground while this was open. */
  pausedMs: number
  pausedSince: number | null
}

export class SearchAttribution {
  private open = new Map<string, Open>()
  private readonly now: () => number

  constructor(now: () => number = Date.now) { this.now = now }

  get size() { return this.open.size }

  /** A result was opened from a search. The newest open of an item wins. */
  note(o: { queryId: string; contentType: string; contentId: string; position: number }): void {
    if (!o?.queryId || !o.contentId) return
    if (o.contentType !== 'POST' && o.contentType !== 'REEL') return
    this.prune()
    this.open.delete(o.contentId)
    if (this.open.size >= MAX_OPEN) {
      const oldest = this.open.keys().next().value
      if (oldest !== undefined) this.open.delete(oldest)
    }
    this.open.set(o.contentId, {
      queryId: o.queryId, contentType: o.contentType, contentId: o.contentId,
      position: o.position, openedAt: this.now(), pausedMs: 0, pausedSince: null,
    })
  }

  /** The app left the foreground: stop the dwell clocks. */
  pauseAll(): void {
    const t = this.now()
    for (const o of this.open.values()) if (o.pausedSince == null) o.pausedSince = t
  }

  /** Back in the foreground. */
  resumeAll(): void {
    const t = this.now()
    for (const o of this.open.values()) {
      if (o.pausedSince != null) { o.pausedMs += Math.max(0, t - o.pausedSince); o.pausedSince = null }
    }
  }

  /**
   * The viewer for `contentId` closed (or a reel finished). Returns the event to queue,
   * or null when the item was not opened from a search or the engagement was too short.
   * The attribution is consumed either way, so one open yields at most one event.
   */
  end(contentId: string, opts: { completed?: boolean; dwellMs?: number } = {}): FeedbackEvent | null {
    this.prune()
    const o = this.open.get(contentId)
    if (!o) return null
    this.open.delete(contentId)
    const t = this.now()
    const paused = o.pausedMs + (o.pausedSince != null ? Math.max(0, t - o.pausedSince) : 0)
    const dwell = opts.dwellMs != null ? opts.dwellMs : Math.max(0, t - o.openedAt - paused)
    const qualifies = o.contentType === 'REEL' ? !!opts.completed : (!!opts.completed || dwell >= POST_MIN_DWELL_MS)
    if (!qualifies) return null
    return {
      queryId: o.queryId, contentType: o.contentType, contentId: o.contentId,
      position: o.position, event: 'WATCH_COMPLETE', dwellMs: Math.round(dwell),
    }
  }

  private prune(): void {
    const t = this.now()
    for (const [k, o] of this.open) if (t - o.openedAt > ATTRIBUTION_TTL_MS) this.open.delete(k)
  }
}
