/* =========================================================
   Error classification for publish jobs — pure.

   Branches on `status` / `code` / `name`, never message text
   (frontend-error-handling.md rule 1). The runner turns each
   class into a state transition:

     ABORT      user cancel / pause / network gate — not a failure
     NETWORK    no connection → PAUSED("Waiting for network"), no attempt burned
     RETRYABLE  5xx, 408, 429, scan-unavailable → backoff, then FAILED_RETRYABLE
     FINAL      nothing a retry fixes (too large, unsupported, invalid) → FAILED_FINAL + a hint
     REJECTED   moderation said no → REJECTED (neutral code, never scores)
   ========================================================= */

export type ErrorClass = 'ABORT' | 'NETWORK' | 'RETRYABLE' | 'FINAL' | 'REJECTED'
export type FailHint = 'TRIM' | 'CHOOSE_ANOTHER' | 'RETRY_LATER' | 'RETRY_NOW' | null

export interface Classified {
  kind: ErrorClass
  code: string
  hint: FailHint
  canAppeal?: boolean
}

interface ErrLike { name?: string; status?: number | null; code?: string; payload?: { error?: string; errorCode?: string; appealable?: boolean; decisionId?: string | number | null } | null }

export function classifyJobError(e: unknown): Classified {
  const err = (e ?? {}) as ErrLike
  const code = String(err.code || err.payload?.errorCode || '')
  const status = typeof err.status === 'number' ? err.status : null

  if (err.name === 'AbortError') return { kind: 'ABORT', code: 'ABORTED', hint: null }

  /* Text moderation v2 (docs/moderation/DESIGN.md 3): a blocked caption is `400 CONTENT_REJECTED`, with `appealable` and a
     `decisionId` when a review can be asked for. Rejected, never retried (the same text can only fail the same way). */
  if (code === 'CONTENT_REJECTED') {
    const appealable = err.payload?.appealable === true && err.payload?.decisionId != null && err.payload?.decisionId !== ''
    return { kind: 'REJECTED', code: 'MODERATION_NOT_APPROVED', hint: null, canAppeal: appealable }
  }
  // Moderation outcomes first: some arrive as 400/403/422.
  if (/NSFW_BLOCKED|MODERATION_NOT_APPROVED|CONTENT_BLOCKED|MODERATION_BLOCKED|MODERATION_REJECTED/.test(code)) {
    return { kind: 'REJECTED', code: code || 'MODERATION_NOT_APPROVED', hint: null, canAppeal: false }
  }
  if (/MODERATION_UNAVAILABLE|SCAN_FAILED|SCREENING_UNAVAILABLE/.test(code)) {
    return { kind: 'RETRYABLE', code, hint: 'RETRY_LATER' }
  }

  if (status == null) return { kind: 'NETWORK', code: 'NETWORK_LOST', hint: 'RETRY_NOW' }

  if (code === 'VIDEO_TOO_LARGE' || code === 'SIZE_MISMATCH' || status === 413) {
    return { kind: 'FINAL', code: code || 'VIDEO_TOO_LARGE', hint: 'TRIM' }
  }
  if (code === 'UNSUPPORTED_FORMAT' || status === 415) return { kind: 'FINAL', code: code || 'UNSUPPORTED_FORMAT', hint: 'CHOOSE_ANOTHER' }
  if (code === 'CORRUPT_FILE' || code === 'INVALID_VIDEO' || code === 'DURATION_TOO_LONG') {
    return { kind: 'FINAL', code, hint: 'CHOOSE_ANOTHER' }
  }
  // The multipart endpoint's ad-hoc bodies: every uploaded key was rolled back, so a plain retry is safe.
  const adHoc = err.payload?.error
  if (adHoc === 'upload_failed' || adHoc === 'post_create_failed') return { kind: 'RETRYABLE', code: adHoc, hint: 'RETRY_NOW' }

  if (status === 429 || code === 'RATE_LIMITED' || code === 'TOO_MANY_ACTIVE_JOBS') return { kind: 'RETRYABLE', code: code || 'RATE_LIMITED', hint: 'RETRY_LATER' }
  if (status === 408 || status === 409 && code === 'ITEM_ALREADY_ATTACHED') return { kind: 'RETRYABLE', code: code || 'REQUEST_TIMEOUT', hint: 'RETRY_NOW' }
  if (status >= 500) return { kind: 'RETRYABLE', code: code || 'SERVER_BUSY', hint: 'RETRY_LATER' }
  return { kind: 'FINAL', code: code || `HTTP_${status}`, hint: null }
}

/** i18n key for a failure code (§5.7). Unknown codes fall back to a generic key. */
export function failMessageKey(code: string | null | undefined): string {
  switch (code) {
    case 'NETWORK_LOST': return 'job.err.network'
    case 'VIDEO_TOO_LARGE': case 'SIZE_MISMATCH': return 'job.err.tooLarge'
    case 'UNSUPPORTED_FORMAT': case 'CORRUPT_FILE': case 'INVALID_VIDEO': return 'job.err.format'
    case 'SERVER_BUSY': case 'RATE_LIMITED': case 'TOO_MANY_ACTIVE_JOBS': case 'MODERATION_UNAVAILABLE': return 'job.err.busy'
    case 'MODERATION_NOT_APPROVED': return 'job.err.rejected'
    default: return 'job.err.generic'
  }
}
