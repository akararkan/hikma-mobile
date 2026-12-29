/* =========================================================
   The one-time notice for signed-in people (docs/guest/BRIEF.md 5.2):
   "People who aren't signed in can now see your public profile and
   posts. Change this in Settings."

   The server decides `needed` (GET /me/onboarding -> guestNotice.needed).
   The boot gate's one onboarding question feeds it here (no second
   request); the sheet host in the signed-in layout shows it. Both
   buttons close it for good (POST /me/guest-notice/ack); a failed
   call shows nothing and the card simply comes back next launch.

   Only an exact `true` shows the card. Nothing here logs and nothing
   is stored on the phone: the server remembers.
   ========================================================= */
export interface NoticeState { readonly needed: boolean | undefined; readonly step: string | null; readonly acked: boolean }

/** Should the card be on screen now? Pure. */
export function noticeVisible(s: { needed?: unknown; step?: string | null; pathname?: string | null; acked?: boolean }): boolean {
  if (s.needed !== true || s.acked) return false
  if (typeof s.step === 'string' && s.step.length > 0) return false          // an onboarding step is waiting: sign-up comes first
  const path = s.pathname || ''
  if (/(^|\/)(sign-up|sign-in|signup|login)(\/|$)/.test(path)) return false   // never on top of the sign-up or sign-in pages (expo-router's pathname has no groups)
  return true
}

/** The `guestNotice.needed` of an onboarding answer, as a strict boolean or undefined. */
export const neededOf = (answer: unknown): boolean | undefined => {
  const g = (answer as { guestNotice?: { needed?: unknown } } | null | undefined)?.guestNotice
  return typeof g?.needed === 'boolean' ? g.needed : undefined
}

/* ---------- one small in-memory store ---------- */
let state: NoticeState = { needed: undefined, step: null, acked: false }
const listeners = new Set<() => void>()
const emit = () => { for (const l of [...listeners]) l() }

export const getNotice = (): NoticeState => state
export function subscribeNotice(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }

/** Feed what the onboarding answer said. Anything but an exact `needed: true` shows nothing. */
export function feedNotice(needed: boolean | undefined, step: string | null): void {
  state = { ...state, needed, step }
  emit()
}
/** Close the card for good (after "Got it" and after "Open settings"). */
export function closeNotice(): void { state = { ...state, acked: true }; emit() }
/** Back to the start: another person signs in, or a test begins. */
export function resetNotice(): void { state = { needed: undefined, step: null, acked: false }; emit() }
