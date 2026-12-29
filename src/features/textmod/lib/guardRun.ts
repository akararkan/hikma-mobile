/* =========================================================
   The loop behind useModeratedSubmit, pure so it can be tested without a screen.

     for each text: check -> (nudge -> Edit | Post anyway) -> the text as it is NOW is compared with what was checked;
     if the person changed it while the check or the nudge was open, the NEW text is checked again.
     Only then does `proceed` run, and `unlock` is called just before it (the composer is frozen until then).

   Never throws: any failure in the check path ends in "run it" (a bug here must never stop a post).
   ========================================================= */
import type { CheckInput, CheckOutcome } from './check'
import { answerNudge, gateText } from './gate'
import type { NudgedSet } from './nudged'

export type GuardInputs = CheckInput | readonly CheckInput[]

export interface GuardRunDeps {
  check: (input: CheckInput) => Promise<CheckOutcome>
  nudged: NudgedSet
  /** Open the nudge and wait for the person's choice. */
  ask: () => Promise<'edit' | 'post'>
  /** The text as it is now (optional: a frozen composer cannot change). */
  current?: () => GuardInputs
  /** Called once, right before `proceed`: the composer may be edited again. */
  unlock: () => void
  proceed: () => unknown | Promise<unknown>
  /** Called when the person chose Edit (nothing is sent). */
  onEdit?: () => void
  /** The nudge was answered (true) / the check is running (false), for the spinner. */
  onChecking?: (running: boolean) => void
  /** The screen went away: stop quietly. */
  alive?: () => boolean
}

export interface GuardRunResult {
  /** 'edited' = the person chose Edit; 'ran' = proceed ran; 'gone' = the screen closed. */
  ended: 'edited' | 'ran' | 'gone'
  ok: unknown
  care: CheckOutcome | null
}

const asList = (v: GuardInputs): readonly CheckInput[] => (Array.isArray(v) ? (v as readonly CheckInput[]) : [v as CheckInput])
const same = (a: readonly CheckInput[], b: readonly CheckInput[]) =>
  a.length === b.length && a.every((x, i) => x.text === b[i].text && x.surface === b[i].surface)

const MAX_ROUNDS = 5

export async function runGuard(given: GuardInputs, d: GuardRunDeps): Promise<GuardRunResult> {
  const alive = d.alive ?? (() => true)
  let inputs = asList(given)
  let care: CheckOutcome | null = null
  let ran = false
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let changed = false
      for (const input of inputs) {
        d.onChecking?.(true)
        const gate = await gateText(input, { check: d.check, nudged: d.nudged })
        d.onChecking?.(false)
        if (gate.outcome.supportCard) care = gate.outcome
        if (!gate.go) {
          if (!alive()) return { ended: 'gone', ok: undefined, care }
          const choice = await d.ask()
          if (answerNudge(choice, input.text, d.nudged) === 'edit') { d.onEdit?.(); return { ended: 'edited', ok: undefined, care } }
        }
        const now = d.current ? asList(d.current()) : null
        if (now && !same(now, inputs)) { inputs = now; changed = true; break }
      }
      if (!changed) break
    }
    ran = true
    d.unlock()
    let ok: unknown
    try { ok = await d.proceed() } catch { ok = false }
    return { ended: 'ran', ok, care }
  } catch {
    d.onChecking?.(false)
    d.unlock()
    if (ran) return { ended: 'ran', ok: false, care }
    let ok: unknown
    try { ok = await d.proceed() } catch { ok = false }
    return { ended: 'ran', ok, care: null }
  }
}
