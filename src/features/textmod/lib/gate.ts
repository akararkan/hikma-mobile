/* =========================================================
   The decision before a write: "check, then nudge or go" (BRIEF 4.2), pure.

   `gateText` asks the check (through an injected function) and says what the screen does next:
     go: true   -> run the write now (allow, limit, hold and block just post: the write decides again);
     go: false  -> show the nudge sheet and wait for Edit or Post anyway.
   A text that was already nudged and posted anyway in this session skips the check (and the nudge) entirely.
   ========================================================= */
import type { CheckInput, CheckOutcome } from './check'
import { ALLOW } from './check'
import type { NudgedSet } from './nudged'

export type GateResult =
  | { go: true; outcome: CheckOutcome; skipped: boolean }
  | { go: false; outcome: CheckOutcome }

export interface GateDeps {
  check: (input: CheckInput) => Promise<CheckOutcome>
  nudged: NudgedSet
}

export async function gateText(input: CheckInput, deps: GateDeps): Promise<GateResult> {
  if (deps.nudged.has(input.text)) return { go: true, outcome: ALLOW, skipped: true }
  const outcome = await deps.check(input)
  if (outcome.action === 'nudge') return { go: false, outcome }
  return { go: true, outcome, skipped: false }
}

/** The person chose in the nudge sheet. "Post anyway" is remembered so the same text is not nudged again. */
export function answerNudge(choice: 'edit' | 'post', text: string, nudged: NudgedSet): 'send' | 'edit' {
  if (choice === 'post') { nudged.add(text); return 'send' }
  return 'edit'
}

/** The care card shows to the author, after a successful write, only when the server asked for it AND the app flag is on. */
export function shouldShowSupportCard(outcome: CheckOutcome, enabled: boolean): boolean {
  return enabled === true && outcome.supportCard === true
}
