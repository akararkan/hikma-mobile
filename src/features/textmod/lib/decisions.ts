/* =========================================================
   "Your recent decisions" and the appeal (docs/moderation/DESIGN.md 5), pure.
   Plain answers only: no reason, no word, no score, no review state beyond open / upheld / overturned.
   ========================================================= */
import type { TextmodKey } from '../strings'

export const APPEAL_NOTE_MAX = 500

const SURFACE_KEY: Record<string, TextmodKey> = {
  username: 'mod.surfaceUsername',
  display_name: 'mod.surfaceName',
  tag: 'mod.surfaceTag',
  bio: 'mod.surfaceBio',
  caption: 'mod.surfaceCaption',
  comment: 'mod.surfaceComment',
  reply: 'mod.surfaceReply',
}
export function surfaceKey(surface: string): TextmodKey { return SURFACE_KEY[surface] ?? 'mod.surfaceOther' }

const ACTION_KEY: Record<string, TextmodKey> = {
  limit: 'mod.actionLimit',
  hold: 'mod.actionHold',
  block: 'mod.actionBlock',
  escalate: 'mod.actionBlock',   // the author is never told it was a safety case: same words as a block
}
export function actionKey(action: string): TextmodKey { return ACTION_KEY[action] ?? 'mod.actionOther' }

/** The one line under a decision that has an appeal. */
export function appealLineKey(status: string | null | undefined, answerKey?: string | null): TextmodKey | null {
  if (status === 'overturned') return 'mod.appealOverturned'
  if (status === 'upheld') return 'mod.appealUpheld'
  if (status === 'open') return answerKey === 'mod.appealOverturned' ? 'mod.appealOverturned' : answerKey === 'mod.appealUpheld' ? 'mod.appealUpheld' : 'mod.statusOpen'
  return null
}

/** "Ask for a review" is offered when the server says the decision is appealable and no appeal exists yet. */
export function canAppeal(d: { appealable: boolean; appealStatus: string | null }): boolean {
  return d.appealable === true && !d.appealStatus
}

/** The sentence for a failed appeal, by status. Never the server's raw text. */
export function appealErrorKey(err: any): TextmodKey {
  const s = err?.status
  if (s === 409) return 'mod.appealExists'
  if (s === 404) return 'mod.appealGone'
  return 'mod.appealFailed'
}

export function clampNote(note: string): string { return Array.from(note).slice(0, APPEAL_NOTE_MAX).join('') }

/** An older server has no my-decisions route (404 / 405): that is "nothing here yet", not a failure worth a retry button. */
export function isNoRoute(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status
  return status === 404 || status === 405
}
