/* =========================================================
   Coming back to a sign-up that was left half done.

   The app keeps ONE thing on the phone: the session id, in the
   keychain (expo-secure-store through shared/storage). Everything
   else is asked of the server (GET /signup/session/{id}). This file
   is the rule for what to do with the answer; the screens only
   draw the result.

     id kept + server says a step      → go to that step
     id kept + 410 (timed out)         → forget the id, say so, start at step 1
     id kept + no answer (offline)     → keep the id, offer "Try again" / "Start over"
     no id                             → start at step 1
   ========================================================= */
import type { Res, SessionView } from '../api/signupApi.ts'
import { isExpired } from './errors.ts'
import { doneBefore, type IdentityStep } from './flow.ts'

export type ResumeOutcome =
  | { readonly kind: 'fresh' }
  | { readonly kind: 'resume'; readonly step: Exclude<IdentityStep, 'phone' | 'otp'>; readonly done: IdentityStep[]; readonly session: SessionView }
  | { readonly kind: 'expired' }
  | { readonly kind: 'offline' }

export function decideResume(storedId: string | null, answer: Res<SessionView> | null): ResumeOutcome {
  if (!storedId || answer === null) return { kind: 'fresh' }
  if (answer.ok) return { kind: 'resume', step: answer.value.resumeStep, done: doneBefore(answer.value.resumeStep), session: answer.value }
  if (isExpired(answer.failure)) return { kind: 'expired' }
  if (answer.failure.kind === 'offline') return { kind: 'offline' }
  /* Any other refusal (a session the server does not know, a bad id): it cannot be resumed, so it is dropped like an expired one. */
  return { kind: 'expired' }
}

/** What the keychain holds. `get`/`set`/`remove` are sync, like shared/storage's secureStorage. */
export interface KeyValue {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}
const SESSION_KEY = 'nibras.signup.session'
const DEVICE_KEY = 'nibras.signup.install'

/** The session id and the random install id, over any key-value store (the keychain in the app, a Map in the tests). */
export function createSignupVault(kv: KeyValue, randomId: () => string) {
  return {
    sessionId: (): string | null => kv.get(SESSION_KEY) || null,
    keepSession: (id: string): void => kv.set(SESSION_KEY, id),
    forgetSession: (): void => kv.remove(SESSION_KEY),
    /** A random id made once per install (at least 16 characters). It is not a hardware id; the server keeps only an HMAC of it. */
    deviceId: (): string => {
      const have = kv.get(DEVICE_KEY)
      if (have && have.length >= 16) return have
      const fresh = randomId()
      kv.set(DEVICE_KEY, fresh)
      return fresh
    },
  }
}
