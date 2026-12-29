/* =========================================================
   PublishJob state machine — spec §5.3, pure.

   One table of ALLOWED transitions; everything else is rejected
   (and the caller logs it). Nothing here touches storage, the
   network or React, so the same module is unit-tested under
   `node --test` and used by the runner unchanged.
   ========================================================= */

export type JobKind = 'POST' | 'REEL' | 'STORY' | 'HIGHLIGHT' | 'AVATAR' | 'COVER' | 'CHAT_ATTACHMENT'

export type JobState =
  | 'DRAFT' | 'PREPARING' | 'COMPRESSING' | 'UPLOADING' | 'PROCESSING' | 'MODERATION_PENDING'
  | 'PUBLISHED' | 'PAUSED' | 'FAILED_RETRYABLE' | 'FAILED_FINAL' | 'REJECTED' | 'CANCELLED'

export const JOB_KINDS: readonly JobKind[] = ['POST', 'REEL', 'STORY', 'HIGHLIGHT', 'AVATAR', 'COVER', 'CHAT_ATTACHMENT']

export const JOB_STATES: readonly JobState[] = [
  'DRAFT', 'PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING', 'MODERATION_PENDING',
  'PUBLISHED', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED',
]

/* From → the states it may move to. PAUSED resumes into whichever phase it was
   in (`resumeState` on the job), so it may re-enter any working phase. */
export const ALLOWED: Readonly<Record<JobState, readonly JobState[]>> = {
  DRAFT: ['PREPARING', 'CANCELLED'],
  /* REJECTED is also reachable from the working phases: the upload endpoints run the image/video gate
     inline, so a refusal can arrive while bytes are still moving (legacy multipart path). */
  PREPARING: ['COMPRESSING', 'UPLOADING', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED'],
  COMPRESSING: ['UPLOADING', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED'],
  UPLOADING: ['PROCESSING', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED'],
  PROCESSING: ['MODERATION_PENDING', 'PUBLISHED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED'],
  MODERATION_PENDING: ['PUBLISHED', 'REJECTED', 'FAILED_RETRYABLE', 'CANCELLED'],
  PAUSED: ['PREPARING', 'COMPRESSING', 'UPLOADING', 'CANCELLED', 'FAILED_FINAL'],
  FAILED_RETRYABLE: ['PREPARING', 'FAILED_FINAL', 'CANCELLED'],
  /* "Fix (for example Trim)" returns the job to a draft the user can edit. */
  FAILED_FINAL: ['DRAFT', 'CANCELLED'],
  /* Owner decision #18: one rejected item holds the whole post; the owner may
     remove the item and resubmit (back to DRAFT) or dismiss. */
  REJECTED: ['DRAFT', 'CANCELLED'],
  PUBLISHED: [],
  CANCELLED: [],
}

export const TERMINAL: readonly JobState[] = ['PUBLISHED', 'CANCELLED']
/** States where the runner owns the job and bytes/CPU are moving. */
export const RUNNING: readonly JobState[] = ['PREPARING', 'COMPRESSING', 'UPLOADING']
/** States that should show in the tracker as "still going". */
export const ACTIVE: readonly JobState[] = ['PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING', 'MODERATION_PENDING', 'PAUSED']
/** States that need the user (shown even when stale). */
export const NEEDS_USER: readonly JobState[] = ['FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED']

export function canTransition(from: JobState, to: JobState): boolean {
  return ALLOWED[from]?.includes(to) ?? false
}

export interface TransitionResult<J> { ok: boolean; job: J; reason?: string }

interface StatefulJob { state: JobState; resumeState?: JobState | null; updatedAt: number }

/** Apply a transition. Illegal ones leave the job untouched and say why. */
export function applyTransition<J extends StatefulJob>(job: J, to: JobState, now: number, patch: Partial<J> = {}): TransitionResult<J> {
  if (job.state === to) return { ok: true, job }          // idempotent: re-asserting the same state is a no-op
  if (!canTransition(job.state, to)) {
    return { ok: false, job, reason: `illegal transition ${job.state} → ${to}` }
  }
  const next: J = { ...job, ...patch, state: to, updatedAt: now }
  /* Remember the working phase a pause interrupted, so Resume re-enters it. */
  if (to === 'PAUSED' && (RUNNING as readonly string[]).includes(job.state)) next.resumeState = job.state
  if (job.state === 'PAUSED' && (RUNNING as readonly string[]).includes(to)) next.resumeState = null
  return { ok: true, job: next }
}

/** Which phase a Resume should re-enter. */
export function resumeTarget(job: StatefulJob): JobState {
  const r = job.resumeState
  return r && (RUNNING as readonly string[]).includes(r) ? r : 'PREPARING'
}

/** Label i18n key for a state (§5.3 table). */
export const LABEL_KEY: Readonly<Record<JobState, string>> = {
  DRAFT: 'job.draft', PREPARING: 'job.preparing', COMPRESSING: 'job.compressing', UPLOADING: 'job.uploading',
  PROCESSING: 'job.processing', MODERATION_PENDING: 'job.review', PUBLISHED: 'job.published', PAUSED: 'job.paused',
  FAILED_RETRYABLE: 'job.failedRetry', FAILED_FINAL: 'job.failedFinal', REJECTED: 'job.rejected', CANCELLED: 'job.cancelled',
}

/** Progress style per state (§5.3): which states may show a percent. */
export type ProgressType = 'none' | 'indeterminate' | 'determinate' | 'complete' | 'frozen'
export function progressType(state: JobState, hasVideo: boolean): ProgressType {
  switch (state) {
    case 'DRAFT': case 'FAILED_FINAL': case 'REJECTED': case 'CANCELLED': return 'none'
    case 'PREPARING': case 'PROCESSING': case 'MODERATION_PENDING': return 'indeterminate'
    case 'COMPRESSING': return hasVideo ? 'determinate' : 'indeterminate'
    case 'UPLOADING': return 'determinate'
    case 'PUBLISHED': return 'complete'
    case 'PAUSED': case 'FAILED_RETRYABLE': return 'frozen'
    default: return 'none'
  }
}

/** User actions per state (§5.3). */
export type JobAction = 'continue' | 'delete' | 'cancel' | 'pause' | 'resume' | 'retry' | 'view' | 'fix' | 'seeReason' | 'appeal'
export function actionsFor(state: JobState, opts: { canAppeal?: boolean } = {}): JobAction[] {
  switch (state) {
    case 'DRAFT': return ['continue', 'delete']
    case 'PREPARING': case 'COMPRESSING': return ['cancel']
    case 'UPLOADING': return ['pause', 'cancel']
    case 'PROCESSING': case 'MODERATION_PENDING': return []
    case 'PUBLISHED': return ['view']
    case 'PAUSED': return ['resume', 'cancel']
    case 'FAILED_RETRYABLE': return ['retry', 'cancel']
    case 'FAILED_FINAL': return ['fix', 'delete']
    case 'REJECTED': return opts.canAppeal ? ['seeReason', 'appeal'] : ['seeReason']
    default: return []
  }
}
