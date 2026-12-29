/* =========================================================
   Search feedback batching (spec §7.4, §11): impressions, clicks
   and dwell go to `POST /api/v1/search/feedback`, which is
   rate-limited (30 calls / minute) and takes at most 100 events.

   Rules this queue enforces so the UI never has to think about it:
     · it NEVER throws and never blocks — `flush` swallows every error;
     · one impression per (query, item) however many times a row
       scrolls in and out;
     · a 429 pauses sending for the server's Retry-After (default 60 s)
       and KEEPS the events; a 400 drops the batch (invalid input never
       becomes valid); network errors retry a bounded number of times;
     · memory is capped — a long offline session drops the OLDEST
       impressions first, never clicks.

   Pure: the transport and the clock are injected. `node --test`.
   ========================================================= */
export type FeedbackEventName = 'IMPRESSION' | 'CLICK' | 'WATCH_COMPLETE' | 'SAVE' | 'SHARE' | 'FOLLOW'

export interface FeedbackEvent {
  queryId: string
  contentType: 'POST' | 'REEL'
  contentId: string
  position: number
  event: FeedbackEventName
  dwellMs?: number
}

export interface FeedbackTransport {
  /** Resolve on success; reject with an error carrying `status` (HTTP) and optionally `retryAfterSeconds`. */
  send(events: FeedbackEvent[]): Promise<unknown>
}

export interface FeedbackQueueOptions {
  now?: () => number
  maxBatch?: number
  maxBuffer?: number
  maxAttempts?: number
  defaultPauseMs?: number
}

const clampPosition = (p: number) => Math.max(0, Math.min(255, Math.trunc(Number(p) || 0)))
const clampDwell = (d: number | undefined) => (d == null ? undefined : Math.max(0, Math.min(3_600_000, Math.trunc(Number(d) || 0))))

export class FeedbackQueue {
  private buf: { e: FeedbackEvent; attempts: number }[] = []
  private seenImpressions = new Set<string>()
  private pausedUntil = 0
  private flushing = false
  private readonly now: () => number
  private readonly maxBatch: number
  private readonly maxBuffer: number
  private readonly maxAttempts: number
  private readonly defaultPauseMs: number

  private readonly transport: FeedbackTransport

  constructor(transport: FeedbackTransport, opts: FeedbackQueueOptions = {}) {
    this.transport = transport
    this.now = opts.now ?? Date.now
    this.maxBatch = Math.min(100, opts.maxBatch ?? 100)
    this.maxBuffer = opts.maxBuffer ?? 500
    this.maxAttempts = opts.maxAttempts ?? 3
    this.defaultPauseMs = opts.defaultPauseMs ?? 60_000
  }

  get size() { return this.buf.length }
  get paused() { return this.now() < this.pausedUntil }

  /** Queue one event. Returns false when it was ignored (no query id, duplicate impression). */
  add(e: FeedbackEvent): boolean {
    if (!e || !e.queryId || !e.contentId) return false
    if (e.contentType !== 'POST' && e.contentType !== 'REEL') return false
    if (e.event === 'IMPRESSION') {
      const k = `${e.queryId}|${e.contentId}`
      if (this.seenImpressions.has(k)) return false
      this.seenImpressions.add(k)
    }
    this.buf.push({
      e: { ...e, position: clampPosition(e.position), dwellMs: clampDwell(e.dwellMs) },
      attempts: 0,
    })
    this.trim()
    return true
  }

  private trim() {
    while (this.buf.length > this.maxBuffer) {
      const i = this.buf.findIndex(x => x.e.event === 'IMPRESSION')
      this.buf.splice(i >= 0 ? i : 0, 1)
    }
  }

  /** Send up to one batch. Safe to call from a timer, on blur and on background. */
  async flush(): Promise<void> {
    if (this.flushing || this.paused || !this.buf.length) return
    this.flushing = true
    const batch = this.buf.splice(0, this.maxBatch)
    try {
      await this.transport.send(batch.map(x => x.e))
    } catch (err: any) {
      const status = Number(err?.status)
      if (status === 429) {
        const secs = Number(err?.retryAfterSeconds ?? err?.details?.retryAfterSeconds)
        this.pausedUntil = this.now() + (secs > 0 ? secs * 1000 : this.defaultPauseMs)
        this.buf.unshift(...batch)
      } else if (status >= 400 && status < 500 && status !== 408) {
        /* invalid (400), unauthorised (401/403), gone (404): retrying cannot help */
      } else {
        const keep = batch.filter(x => ++x.attempts < this.maxAttempts)
        this.buf.unshift(...keep)
      }
    } finally {
      this.flushing = false
    }
    this.trim()
  }

  /** Drain everything the transport will take right now (blur / app background). */
  async drain(): Promise<void> {
    let guard = 20
    while (this.buf.length && !this.paused && guard-- > 0) {
      const before = this.buf.length
      await this.flush()
      if (this.buf.length >= before) break
    }
  }

  /** Forget impression de-duplication for a finished query. */
  forgetQuery(queryId: string) {
    for (const k of this.seenImpressions) if (k.startsWith(`${queryId}|`)) this.seenImpressions.delete(k)
  }
}
