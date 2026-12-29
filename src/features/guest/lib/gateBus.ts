/* =========================================================
   The gate's one shared state: the open/closed machine
   (lib/gateState.ts) and the way a screen asks for the sheet
   without owning one.

   `openGate(view)` is what the gate port's handler, the soft
   nudge and the account-only route guard call. The sheet itself
   is drawn once, by GuestGateHost.
   ========================================================= */
import { createGateState, type GateView } from './gateState'

export const gate = createGateState(() => Date.now())

type Listener = () => void
const listeners = new Set<Listener>()
const emit = () => { for (const l of [...listeners]) { try { l() } catch { /* one bad listener must not stop the rest */ } } }

let snapshot: GateView | null = null
export const gateSnapshot = (): GateView | null => snapshot
export function subscribeGate(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }

/** Ask for the sheet. Returns whether it opened (a second tap while it is open, or a sheet closed a moment ago, does not). */
export function openGate(view: GateView): boolean {
  const opened = gate.request(view)
  if (opened) { snapshot = view; emit() }
  return opened
}

/** The sheet went away. Returns what was open. */
export function closeGate(): GateView | null {
  const was = gate.close()
  snapshot = null
  emit()
  return was
}

/** The person left for sign-up or log-in. */
export function leaveGate(): void {
  gate.leave()
  snapshot = null
  emit()
}

/* ---- the guest settings sheet (language and appearance) is drawn by the same host ---- */
let settingsOpen = false
export const settingsSnapshot = (): boolean => settingsOpen
export function openGuestSettings(): void { if (!settingsOpen) { settingsOpen = true; emit() } }
export function closeGuestSettings(): void { if (settingsOpen) { settingsOpen = false; emit() } }
