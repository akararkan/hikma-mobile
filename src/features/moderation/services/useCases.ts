/* =========================================================
   Moderation use cases — dependency-injected, React-free.

   The staff console's rules, lifted out of screens:

   · the review-queue filters are NOT composable: `slaBreached`
     wins and `entityType` is dropped;
   · a single decision needs no step-up; a bulk decision does,
     and the server caps it at 100 ids, so the caller's list is
     chunked and EVERY chunk runs inside the injected step-up
     runner (one dialog covers the run — the server arms ~300s);
   · a step-up the user dismissed is a CANCEL, not an error —
     it stops the run quietly and reports what already landed;
   · `teachModel` is a silent no-op for private chat messages,
     so it is never sent for them and never promised in the UI.
   ========================================================= */
import type {
  BulkOutcome, DecisionAction, ModerationGateway, ReviewCase, ReviewList, ReviewListArgs,
} from '../types'

/** Wraps a step-up-guarded write. Production passes `security.withStepUp`-backed code;
 *  tests pass `fn => fn()`. Rejects with a `cancelled` error when the user dismisses the prompt. */
export type StepUpRunner = <T>(action: () => Promise<T>) => Promise<T>

/** Run the action directly — for callers/mocks with no step-up host. */
export const noStepUp: StepUpRunner = action => action()

/** True for a step-up prompt the user dismissed — render NOTHING. */
export function isStepUpCancelled(e: any): boolean {
  return !!e && (e.cancelled === true || e.stepUpCancelled === true)
}

/** Private chat bodies never reach staff; `teachModel` does nothing for them. */
const NO_TEACH_TYPES = new Set(['CHAT_MESSAGE'])
const canTeach = (entityType?: string) => !NO_TEACH_TYPES.has(String(entityType || '').replace(/-/g, '_').toUpperCase())

export const BULK_DECISION_LIMIT = 100

/** Normalise queue filters to what the server will actually honour. */
export function reviewQueryArgs(args: ReviewListArgs = {}): ReviewListArgs {
  const out = { ...args }
  if (out.slaBreached) delete out.entityType
  return out
}

/** Load a page of the review queue with the non-composable filter rule applied. */
export async function loadReviewQueue(gw: ModerationGateway, args: ReviewListArgs = {}): Promise<ReviewList> {
  return gw.review.list(reviewQueryArgs(args))
}

export interface DecisionOptions { reason?: string; teachModel?: boolean }
export interface DecisionResult { row: ReviewCase; /** Whether the decision was also queued as a training example. */ taughtModel: boolean }

/** Decide ONE case. No step-up is involved (deliberate: the everyday act). */
export async function decideCase(
  gw: ModerationGateway, review: Pick<ReviewCase, 'caseId' | 'entityType'>, action: DecisionAction, opts: DecisionOptions = {},
): Promise<DecisionResult> {
  const teach = !!opts.teachModel && canTeach(review.entityType)
  const row = await gw.review.decide(review.caseId, {
    action, reason: opts.reason?.trim() || undefined, teachModel: teach || undefined,
  })
  return { row, taughtModel: teach }
}

export interface BulkDecisionResult {
  ok: string[]
  failed: { caseId: string; error: string }[]
  /** The user dismissed the step-up prompt; `ok`/`failed` cover only chunks that ran before it. */
  cancelled: boolean
}

/** Decide many cases: chunks of 100, each inside the step-up runner. */
export async function decideMany(
  gw: ModerationGateway, caseIds: readonly string[], action: DecisionAction,
  opts: DecisionOptions = {}, stepUp: StepUpRunner = noStepUp,
): Promise<BulkDecisionResult> {
  const ids = [...new Set(caseIds.filter(Boolean))]
  const result: BulkDecisionResult = { ok: [], failed: [], cancelled: false }
  for (let i = 0; i < ids.length; i += BULK_DECISION_LIMIT) {
    const chunk = ids.slice(i, i + BULK_DECISION_LIMIT)
    let rows: BulkOutcome[]
    try {
      rows = await stepUp(() => gw.review.bulk({
        action, caseIds: chunk, reason: opts.reason?.trim() || undefined, teachModel: opts.teachModel || undefined,
      }))
    } catch (e) {
      if (isStepUpCancelled(e)) { result.cancelled = true; return result }
      throw e
    }
    for (const r of rows) {
      if (r.outcome === 'ok') result.ok.push(r.caseId)
      else result.failed.push({ caseId: r.caseId, error: r.error || 'Failed' })
    }
  }
  return result
}

export interface BandPatch { low?: number | null; high?: number | null }

/** Client-side mirror of the server's threshold rules; [] means valid. */
export function thresholdProblems(labels: Record<string, BandPatch>): string[] {
  const out: string[] = []
  const entries = Object.entries(labels || {})
  if (!entries.length) out.push('Change at least one band.')
  for (const [label, { low, high }] of entries) {
    for (const v of [low, high]) {
      if (v != null && !(Number.isFinite(v) && v >= 0 && v <= 1)) out.push(`${label}: values must be between 0 and 1.`)
    }
    if (low != null && high != null && high < low) out.push(`${label}: high must be at least low.`)
  }
  return out
}

/** Patch threshold bands. Validates first; runs inside the step-up runner. Omit `entityType` for the GLOBAL band. */
export async function tuneThresholds(
  gw: ModerationGateway, args: { entityType?: string; labels: Record<string, BandPatch> }, stepUp: StepUpRunner = noStepUp,
) {
  const problems = thresholdProblems(args.labels)
  if (problems.length) throw new Error(problems[0])
  return stepUp(() => gw.settings.putThresholds(args))
}
