/* =========================================================
   The gate port, pure half (docs/guest/BRIEF.md 4.3 and 4.4).

   One question for the whole app: "may this person do this
   now?". A signed-in member always may. A guest may do the open
   actions; every account action is GATED: nothing is sent and a
   sheet is shown instead. An action nobody listed is refused for
   everyone (fail closed).

   The answer comes from `decideAction` in @nibras/guest-core (the
   tested rules). The sheet is drawn by whoever registers a handler
   (features/guest GuestGateHost), so shared/ never imports a
   feature (architecture rule R1) and this file never imports the
   router, the session or React: it is tested under Node.
   ========================================================= */
import { GUEST, MEMBER, decideAction, type GatedAction, type Target } from '@nibras/guest-core'

/** What the sheet is told. `copy` is a locale key of the guest string table (gate.like, gate.follow, ...). */
export interface GateRequest { readonly action: GatedAction; readonly copy: string; readonly target: Target | null }
export type GateHandler = (request: GateRequest) => void

export interface GatePortDeps {
  /** True when a session token is on the device. */
  isSignedIn(): boolean
}

export interface GatePort {
  /** Register (or clear, with null) the one function that opens the gate sheet. Mirrors setStepUpPrompt. */
  setGateHandler(fn: GateHandler | null): void
  /**
   * true  = go ahead (a member, or an open action).
   * false = stop: a gate was asked for (a guest) or the action was refused. Nothing may be sent.
   */
  requireAccount(action: string, target?: Target | null): boolean
}

export function createGatePort(deps: GatePortDeps): GatePort {
  let handler: GateHandler | null = null
  return {
    setGateHandler(fn) { handler = fn },
    requireAccount(action, target) {
      const signedIn = deps.isSignedIn()
      const decision = decideAction(signedIn ? MEMBER : GUEST, action, target ?? null)
      if (decision.kind === 'allow') return true
      if (decision.kind === 'deny') {
        /* A member is never stopped by the SHAPE of an id (the server checks every write anyway); an action nobody
           listed is a bug and is refused for everybody. */
        return signedIn && decision.code === 'bad_target'
      }
      if (handler) {
        try { handler({ action: decision.action, copy: decision.copy, target: decision.target }) } catch { /* a broken sheet must never turn into a write */ }
      }
      return false
    },
  }
}
