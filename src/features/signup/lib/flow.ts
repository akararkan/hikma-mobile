/* =========================================================
   Where the person is in the 11 steps, and where they may go.

   Pure. Built on signup-core's step table (STEPS, canEnter,
   nextStep, progress) so the app and the server agree on the
   order. This file adds only what the app needs on top:

     - which route draws which step;
     - the "may I show this screen?" answer (the step guard);
     - what the server's `resumeStep` means for what is done;
     - where Back goes (never into a finished step).

   Steps 1 to 6 are "identity": nothing is an account until step 6
   ends. After that every identity screen is closed for good
   (canEnter), so the guard sends the person on, never back.
   ========================================================= */
import { STEPS, accountExists, canEnter, nextStep, type FlowState, type StepId } from '@nibras/signup-core'
import { AFTER_SECURE_ROUTE } from './afterSecure.ts'

/** The six steps this half of the flow draws. */
export type IdentityStep = Extract<StepId, 'phone' | 'otp' | 'name' | 'birthday' | 'username' | 'secure'>
export const IDENTITY_STEPS: readonly IdentityStep[] = ['phone', 'otp', 'name', 'birthday', 'username', 'secure']

/** How many steps the progress bar shows. Steps 7 to 11 are built later; the total stays right now. */
export const TOTAL_STEPS: number = STEPS.length

export const ROUTES = {
  phone: '/(auth)/sign-up',
  otp: '/(auth)/sign-up/code',
  name: '/(auth)/sign-up/name',
  birthday: '/(auth)/sign-up/birthday',
  username: '/(auth)/sign-up/username',
  secure: '/(auth)/sign-up/password',
  blocked: '/(auth)/sign-up/blocked',
} as const
export type SignupRoute = (typeof ROUTES)[keyof typeof ROUTES] | typeof AFTER_SECURE_ROUTE

/** What the app knows, all of it in memory. `done` lists finished steps by signup-core's ids. */
export interface Snapshot {
  /** A session exists on the server (the code was verified, or a stored one was resumed). */
  readonly hasSession: boolean
  /** A code was sent in this run of the app (so the code screen has something to ask about). */
  readonly codeSent: boolean
  /** Under 13 or too many tries: the neutral terminal screen. */
  readonly blocked: boolean
  /** Identity steps already finished with the server. */
  readonly done: readonly IdentityStep[]
}
export const EMPTY: Snapshot = { hasSession: false, codeSent: false, blocked: false, done: [] }

/** The server's `resumeStep` → the steps that must already be done. */
export function doneBefore(resume: 'name' | 'birthday' | 'username' | 'secure'): IdentityStep[] {
  const at = IDENTITY_STEPS.indexOf(resume)
  return IDENTITY_STEPS.slice(0, at)
}

const flowOf = (s: Snapshot): FlowState => ({ done: s.done, skipped: [], blocked: s.blocked ? 'underage' : null })

/** The step the person should be on now (`after` = the account exists, steps 1 to 6 are closed for good). */
export function currentStep(s: Snapshot): IdentityStep | 'blocked' | 'after' {
  if (s.blocked) return 'blocked'
  if (accountExists(flowOf(s))) return 'after'
  const n = nextStep(flowOf(s))
  return IDENTITY_STEPS.find(x => x === n) ?? 'phone'
}

/** Where the person belongs right now (used after a resume, and by the guard's redirects). */
export const routeForSnapshot = (s: Snapshot): SignupRoute => {
  const where = currentStep(s)
  if (where === 'blocked') return ROUTES.blocked
  if (where === 'after') return AFTER_SECURE_ROUTE
  /* Without a session only the first two steps can be drawn. */
  return !s.hasSession ? (s.codeSent ? ROUTES.otp : ROUTES.phone) : ROUTES[where]
}

export type Guard = { readonly allowed: true } | { readonly allowed: false; readonly redirect: SignupRoute }

/** May `step` be drawn? If not, say where to go instead. A finished step is never re-entered; Back inside the unfinished ones is always fine. */
export function guard(step: IdentityStep, s: Snapshot): Guard {
  if (s.blocked) return { allowed: false, redirect: ROUTES.blocked }
  if (accountExists(flowOf(s))) return { allowed: false, redirect: AFTER_SECURE_ROUTE }
  if (step === 'phone') return { allowed: true }
  if (step === 'otp') return s.codeSent && !s.hasSession ? { allowed: true } : { allowed: false, redirect: routeForSnapshot(s) }
  // name, birthday, username, secure all need a live session and every required step before them.
  return s.hasSession && canEnter(flowOf(s), step) ? { allowed: true } : { allowed: false, redirect: routeForSnapshot(s) }
}

/** Back from a step. `null` = Back needs its own question first (leave sign-up, or "use a different number?"). */
export function backRoute(step: IdentityStep | 'blocked' | 'after'): SignupRoute | null {
  switch (step) {
    case 'otp': return ROUTES.phone
    case 'birthday': return ROUTES.name
    case 'username': return ROUTES.birthday
    case 'secure': return ROUTES.username
    default: return null
  }
}

/** 1-based position for "Step 3 of 11". */
export function positionOf(step: IdentityStep): { n: number; total: number } {
  return { n: STEPS.findIndex(s => s.id === step) + 1, total: TOTAL_STEPS }
}

/** Mark `step` finished (keeps order, no duplicates). */
export function withDone(done: readonly IdentityStep[], ...steps: IdentityStep[]): IdentityStep[] {
  const set = new Set<IdentityStep>([...done, ...steps])
  return IDENTITY_STEPS.filter(s => set.has(s))
}
