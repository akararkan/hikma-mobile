/* =========================================================
   The gate sheet's open/closed rules, pure (docs/guest/BRIEF.md 4.4).

     One at a time   a second request while a sheet is open is ignored,
                     so a double tap opens ONE sheet (and later performs
                     one like).
     Not again       a sheet the person just closed for the same thing
                     does not come straight back (REOPEN_GUARD_MS).
     Only when asked the sheet opens because of a gated action, the soft
                     nudge, or an account-only screen: never from here on
                     its own, never on a timer.
   ========================================================= */
import type { GatedAction, Target } from '@nibras/guest-core'
import type { GuestKey } from './strings'

/** After "Not now" the same thing does not reopen within this time. */
export const REOPEN_GUARD_MS = 3000

export interface GateView {
  /** What opened it: an action the person tapped, the nudge, or an account-only screen. */
  readonly source: 'action' | 'nudge' | 'route'
  readonly action: GatedAction | null
  readonly target: Target | null
  /** The string-table key of the one-line message. */
  readonly copy: GuestKey
  /** Where to come back to after sign-up (a core path). */
  readonly returnTo: string
}

export const sameThing = (a: GateView, b: GateView): boolean =>
  a.source === b.source && a.action === b.action && a.copy === b.copy && a.target?.kind === b.target?.kind && a.target?.id === b.target?.id

export function createGateState(clock: () => number) {
  let open: GateView | null = null
  let lastClosed: { view: GateView; at: number } | null = null
  return {
    current: (): GateView | null => open,
    /** true = the sheet should open now. */
    request(view: GateView): boolean {
      if (open) return false
      if (lastClosed && sameThing(lastClosed.view, view) && clock() - lastClosed.at < REOPEN_GUARD_MS) return false
      open = view
      return true
    },
    /** The sheet went away (Not now, Back, tap outside). */
    close(): GateView | null {
      const was = open
      if (was) lastClosed = { view: was, at: clock() }
      open = null
      return was
    },
    /** The person went on to sign up or log in: the sheet is done and nothing needs guarding. */
    leave(): void { open = null; lastClosed = null },
  }
}
