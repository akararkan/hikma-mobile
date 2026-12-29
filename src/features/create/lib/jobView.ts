/* =========================================================
   jobView — everything a row needs to draw a job, pure.

   The labels are i18n KEYS (the caller translates), so the
   same function serves the tracker, the details sheet and the
   uploads page, and `node --test` can pin the rules.
   ========================================================= */
import { actionsFor, progressType } from './jobMachine.ts'
import type { JobAction } from './jobMachine.ts'
import { overallProgress } from './progress.ts'
import { failMessageKey } from './errors.ts'
import type { PublishJob } from './jobTypes.ts'

export type JobTone = 'accent' | 'success' | 'danger' | 'muted'

export interface JobView {
  /** i18n key of the state label — pause reasons get their own ("Waiting for network"). */
  labelKey: string
  /** i18n key of the failure line, when there is one. */
  failKey: string | null
  pct: number
  /** Show a printed percent only when this is true. */
  determinate: boolean
  /** Show the calm indeterminate animation. */
  indeterminate: boolean
  /** Paused / failed: the bar is frozen where it stopped. */
  frozen: boolean
  actions: JobAction[]
  tone: JobTone
  /** Tell the user to keep the app open (we cannot promise background uploads). */
  keepOpen: boolean
  /** Short kind label key. */
  kindKey: string
}

export function jobView(job: PublishJob): JobView {
  const hasVideo = job.items.some(i => i.mediaKind === 'VIDEO')
  const type = progressType(job.state, hasVideo)
  const p = overallProgress({ state: job.state, resumeState: job.resumeState, items: job.items, maxPct: job.maxPct })

  let labelKey = `job.${labelName(job.state)}`
  if (job.state === 'PAUSED') {
    if (job.pausedReason === 'NETWORK') labelKey = 'job.waitingNetwork'
    else if (job.pausedReason === 'WIFI_ONLY') labelKey = 'job.waitingWifi'
    else if (job.pausedReason === 'RESTART') labelKey = 'job.restarted'
  }

  const failing = job.state === 'FAILED_RETRYABLE' || job.state === 'FAILED_FINAL' || job.state === 'REJECTED'
  const tone: JobTone = failing ? 'danger' : job.state === 'PUBLISHED' ? 'success' : job.state === 'PAUSED' ? 'muted' : 'accent'
  const working = job.state === 'PREPARING' || job.state === 'COMPRESSING' || job.state === 'UPLOADING'

  return {
    labelKey,
    failKey: failing ? failMessageKey(job.state === 'REJECTED' ? (job.rejectionCode ? 'MODERATION_NOT_APPROVED' : job.failCode) : job.failCode) : null,
    pct: p.pct,
    determinate: type === 'determinate' && p.determinate,
    indeterminate: type === 'indeterminate',
    frozen: type === 'frozen',
    actions: actionsFor(job.state, { canAppeal: job.canAppeal }),
    tone,
    keepOpen: working || (job.state === 'PAUSED' && job.pausedReason !== 'USER'),
    kindKey: `job.kind.${job.kind}`,
  }
}

function labelName(state: PublishJob['state']): string {
  switch (state) {
    case 'DRAFT': return 'draft'
    case 'PREPARING': return 'preparing'
    case 'COMPRESSING': return 'compressing'
    case 'UPLOADING': return 'uploading'
    case 'PROCESSING': return 'processing'
    case 'MODERATION_PENDING': return 'review'
    case 'PUBLISHED': return 'published'
    case 'PAUSED': return 'paused'
    case 'FAILED_RETRYABLE': return 'failedRetry'
    case 'FAILED_FINAL': return 'failedFinal'
    case 'REJECTED': return 'rejected'
    default: return 'cancelled'
  }
}

/** "1.2 MB" — decimal megabytes, one decimal under 10. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = n
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${i === 0 || v >= 10 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

/** One-line summary for a job's items: "3 photos" is avoided (plural-sensitive) — a count and the kind. */
export function itemCount(job: PublishJob): number { return job.items.length }
