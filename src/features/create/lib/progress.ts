/* =========================================================
   Progress math — spec §5.4, pure.

   Honest: a percent exists only while we truly know it
   (COMPRESSING video, UPLOADING). Monotonic: it never goes
   backwards — a restarted phase changes the LABEL, not the bar.
   Weighted: phase weights come from config; multi-item jobs
   weigh each item by its byte size.
   ========================================================= */
import type { JobState } from './jobMachine.ts'

export interface PhaseWeights { PREPARING: number; COMPRESSING: number; UPLOADING: number; PROCESSING: number }

/** Starting values — tune from real timing data (spec §5.4 / §15). */
export const PROGRESS_WEIGHTS: { image: PhaseWeights; video: PhaseWeights } = {
  image: { PREPARING: 5, COMPRESSING: 15, UPLOADING: 65, PROCESSING: 15 },
  video: { PREPARING: 3, COMPRESSING: 30, UPLOADING: 52, PROCESSING: 15 },
}

export interface ProgressItem {
  mediaKind: 'IMAGE' | 'VIDEO' | 'FILE' | 'AUDIO'
  bytesTotal: number
  /** Bytes acknowledged by the server — not merely sent. */
  bytesConfirmed: number
  /** 0..1, only meaningful for video compression. */
  compressFraction?: number
  compressDone?: boolean
}

export interface ProgressInput {
  state: JobState
  resumeState?: JobState | null
  items: ProgressItem[]
  /** Highest percent ever shown for this job (monotonic floor). */
  maxPct?: number
}

export const weightsFor = (items: ProgressItem[]): PhaseWeights =>
  items.some(i => i.mediaKind === 'VIDEO') ? PROGRESS_WEIGHTS.video : PROGRESS_WEIGHTS.image

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0)
const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/** Size-weighted mean of a per-item fraction; items without bytes count equally. */
function sizeWeighted(items: ProgressItem[], f: (i: ProgressItem) => number): number {
  if (!items.length) return 0
  const total = sum(items.map(i => Math.max(0, i.bytesTotal)))
  if (total <= 0) return sum(items.map(f)) / items.length
  return sum(items.map(i => f(i) * Math.max(0, i.bytesTotal))) / total
}

export interface ProgressResult {
  /** Whole percent 0..100, monotonic. */
  pct: number
  /** True only when `pct` is a real measurement the UI may print. */
  determinate: boolean
  /** The phase the bar is currently in. */
  phase: 'PREPARING' | 'COMPRESSING' | 'UPLOADING' | 'PROCESSING' | 'DONE' | 'NONE'
}

export function overallProgress(input: ProgressInput): ProgressResult {
  const { state, items } = input
  const w = weightsFor(items)
  const hasVideo = items.some(i => i.mediaKind === 'VIDEO')
  const phaseOf: JobState = state === 'PAUSED' || state === 'FAILED_RETRYABLE'
    ? (input.resumeState ?? state)
    : state

  let raw = 0
  let determinate = false
  let phase: ProgressResult['phase'] = 'NONE'

  const done = (p: keyof PhaseWeights) => w[p]
  switch (phaseOf) {
    case 'DRAFT': case 'CANCELLED': case 'FAILED_FINAL': case 'REJECTED':
      raw = input.maxPct ?? 0
      break
    case 'PREPARING':
      raw = 0; phase = 'PREPARING'
      break
    case 'COMPRESSING': {
      phase = 'COMPRESSING'
      const f = sizeWeighted(items, i => (i.compressDone ? 1 : clamp01(i.compressFraction ?? 0)))
      raw = done('PREPARING') + w.COMPRESSING * f
      determinate = hasVideo
      break
    }
    case 'UPLOADING': {
      phase = 'UPLOADING'
      const f = sizeWeighted(items, i => (i.bytesTotal > 0 ? clamp01(i.bytesConfirmed / i.bytesTotal) : 0))
      raw = done('PREPARING') + w.COMPRESSING + w.UPLOADING * f
      determinate = true
      break
    }
    case 'PROCESSING':
      phase = 'PROCESSING'
      raw = done('PREPARING') + w.COMPRESSING + w.UPLOADING     // processing itself is indeterminate
      break
    case 'MODERATION_PENDING':
      phase = 'PROCESSING'
      raw = 100
      break
    case 'PUBLISHED':
      phase = 'DONE'; raw = 100; determinate = true
      break
    default:
      raw = input.maxPct ?? 0
  }
  /* Paused / failed freeze at the last honest value; they keep the determinate
     flag of the phase they froze in so the bar stays a bar, not a spinner. */
  if (state === 'PAUSED' || state === 'FAILED_RETRYABLE') {
    determinate = phaseOf === 'UPLOADING' || (phaseOf === 'COMPRESSING' && hasVideo)
  }
  const floor = input.maxPct ?? 0
  const pct = Math.min(100, Math.max(floor, Math.round(raw)))
  return { pct, determinate, phase }
}

/** Monotonic merge: the shown value never decreases. */
export const monotonic = (prev: number, next: number): number => Math.max(prev, Math.min(100, Math.max(0, next)))

/* ---------------------------------------------------------
   ETA — exponential moving average of throughput.
   No ETA for the first 3 s; at most one update per second; the
   displayed value is smoothed again so it never jumps.
   --------------------------------------------------------- */
export interface EtaState {
  startedAt: number
  lastSampleAt: number
  lastBytes: number
  /** EMA of bytes/second. */
  rate: number
  /** Last published (smoothed) ETA in seconds, or null. */
  eta: number | null
  lastEtaAt: number
}

export const ETA_WARMUP_MS = 3000
export const ETA_ALPHA = 0.3        // throughput EMA
export const ETA_SMOOTH = 0.5       // displayed-ETA smoothing
export const ETA_MIN_INTERVAL_MS = 1000

export const newEta = (now: number, bytes = 0): EtaState =>
  ({ startedAt: now, lastSampleAt: now, lastBytes: bytes, rate: 0, eta: null, lastEtaAt: 0 })

export function updateEta(s: EtaState, now: number, bytesConfirmed: number, bytesTotal: number): EtaState {
  const dt = (now - s.lastSampleAt) / 1000
  if (dt <= 0) return s
  const inst = Math.max(0, bytesConfirmed - s.lastBytes) / dt
  const rate = s.rate === 0 ? inst : ETA_ALPHA * inst + (1 - ETA_ALPHA) * s.rate
  let { eta, lastEtaAt } = s
  const warm = now - s.startedAt >= ETA_WARMUP_MS
  if (!warm || rate <= 0 || bytesTotal <= bytesConfirmed) {
    if (bytesTotal <= bytesConfirmed) { eta = 0 }
    else if (!warm) { eta = null }
  } else if (now - lastEtaAt >= ETA_MIN_INTERVAL_MS) {
    const target = (bytesTotal - bytesConfirmed) / rate
    eta = eta == null ? target : ETA_SMOOTH * target + (1 - ETA_SMOOTH) * eta
    lastEtaAt = now
  }
  return { ...s, lastSampleAt: now, lastBytes: bytesConfirmed, rate, eta, lastEtaAt }
}

export interface EtaLabel { unit: 'seconds' | 'minutes'; value: number }
/** Seconds under a minute, minutes above (rounded up so it never promises too much). */
export function formatEta(eta: number | null): EtaLabel | null {
  if (eta == null || !Number.isFinite(eta) || eta <= 0) return null
  return eta < 60 ? { unit: 'seconds', value: Math.max(1, Math.round(eta)) } : { unit: 'minutes', value: Math.ceil(eta / 60) }
}

/* ---------------------------------------------------------
   Screen-reader announcements: every 10 % and on state change.
   --------------------------------------------------------- */
export function shouldAnnounce(prev: { pct: number; state: JobState }, next: { pct: number; state: JobState }): boolean {
  if (prev.state !== next.state) return true
  return Math.floor(next.pct / 10) > Math.floor(prev.pct / 10)
}

/* ---------------------------------------------------------
   Retry — exponential backoff with jitter, bounded attempts.
   --------------------------------------------------------- */
export const RETRY = { baseMs: 2000, capMs: 60000, maxAttempts: 5, jitter: 0.25 } as const

/** `rand` in [0,1). attempt is 1-based. */
export function backoffMs(attempt: number, rand: number = Math.random()): number {
  const exp = Math.min(RETRY.capMs, RETRY.baseMs * 2 ** Math.max(0, attempt - 1))
  const spread = exp * RETRY.jitter
  return Math.round(exp - spread + rand * 2 * spread)
}
export const shouldGiveUp = (attempt: number): boolean => attempt >= RETRY.maxAttempts
