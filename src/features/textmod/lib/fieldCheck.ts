/* =========================================================
   Names and tags are checked as the person types, as normal field validation (docs/moderation/BRIEF.md 4.2, 4.5):
   after 600 ms without typing, never on every key. A name or tag the check calls `block` shows "This name can't be
   used. Please choose another." under the field. Nothing else changes: no strike for trying a name, and the write
   decides again. A slow, failed or throttled check says nothing (fail open: the field stays as it was).

   Pure and timer-injected so the node tests need no clock. Nothing is stored or logged.
   ========================================================= */
import { FIELD_DEBOUNCE_MS, type CheckInput, type CheckOutcome, type CheckSurface } from './check'

export type FieldState = 'idle' | 'checking' | 'ok' | 'blocked'
export interface FieldVerdict { state: FieldState; key: 'mod.blockName' | null }
export const IDLE: FieldVerdict = Object.freeze({ state: 'idle', key: null }) as FieldVerdict

/** Only a real `block` answer blocks. A fail-open answer is "ok" (it said nothing). */
export function verdictOf(outcome: CheckOutcome): FieldVerdict {
  if (outcome.failedOpen) return { state: 'ok', key: null }
  return outcome.action === 'block' ? { state: 'blocked', key: 'mod.blockName' } : { state: 'ok', key: null }
}

export interface FieldCheckerDeps {
  check: (input: CheckInput) => Promise<CheckOutcome>
  onChange: (v: FieldVerdict) => void
  debounceMs?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
}

export function createFieldChecker(deps: FieldCheckerDeps) {
  const ms = deps.debounceMs ?? FIELD_DEBOUNCE_MS
  const set = deps.setTimer ?? ((fn, t) => setTimeout(fn, t))
  const clear = deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>))
  let timer: unknown = null
  let gen = 0
  const stop = () => { if (timer !== null) { clear(timer); timer = null } }
  return {
    /** Call on every change. Empty text, or `enabled` false, resets to idle at once and asks nothing. */
    update(surface: CheckSurface, text: string, enabled = true) {
      stop()
      const mine = ++gen
      if (!enabled || !text.trim()) { deps.onChange(IDLE); return }
      deps.onChange(IDLE)
      timer = set(() => {
        timer = null
        deps.onChange({ state: 'checking', key: null })
        deps.check({ surface, text }).then(
          o => { if (mine === gen) deps.onChange(verdictOf(o)) },
          () => { if (mine === gen) deps.onChange({ state: 'ok', key: null }) },
        )
      }, ms)
    },
    dispose() { gen++; stop() },
  }
}
