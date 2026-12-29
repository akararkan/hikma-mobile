/* =========================================================
   The /signup/* client (docs/signup/API.md, base /api/v1).

   Typed, and PURE: it takes a `Transport` (the app's http layer in
   api/httpTransport.ts, a fake in the tests) and never throws. Every
   call answers `{ ok: true, value }` or `{ ok: false, failure }`, so a
   screen switches on the result and lib/errors.ts turns a failure into
   a sentence.

   Privacy: this file builds request bodies and reads answers. It does
   not log, and it does not keep anything. The phone number, the code,
   the birth date and the password exist only in the arguments of one
   call.
   ========================================================= */
import type { SignupFailure } from '../lib/errors.ts'

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
export interface Transport {
  /** Resolve with the parsed JSON body (null for 204). Reject with an error that has `status`, `code` and `details` (ApiError), or no `status` when the server could not be reached. */
  call(method: Method, path: string, body?: unknown): Promise<unknown>
}

export type Res<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: SignupFailure }
const good = <T>(value: T): Res<T> => ({ ok: true, value })
const bad = (failure: SignupFailure): Res<never> => ({ ok: false, failure })
/** An answer that is not the shape the contract promises. Treated as a plain server problem. */
const MALFORMED: SignupFailure = { kind: 'api', status: 502, code: 'MALFORMED_RESPONSE', details: null }

/** Anything thrown by the transport → a failure. No `status` = no answer at all (offline, timeout). */
export function failureOf(e: unknown): SignupFailure {
  const err = e as { status?: unknown; code?: unknown; details?: unknown } | null
  if (!err || typeof err.status !== 'number') return { kind: 'offline' }
  const d = err.details && typeof err.details === 'object' ? (err.details as Record<string, unknown>) : null
  return { kind: 'api', status: err.status, code: typeof err.code === 'string' ? err.code : '', details: d }
}

export type SignupStepId = 'name' | 'birthday' | 'username' | 'secure'
const RESUME: ReadonlySet<string> = new Set(['name', 'birthday', 'username', 'secure'])

export interface UsernameCheck {
  readonly unavailable: readonly { readonly username: string; readonly why: string }[]
  readonly suggestions: readonly string[]
}
export type VerifyResult =
  | { readonly kind: 'exists' }
  | { readonly kind: 'session'; readonly sessionId: string; readonly resumeStep: SignupStepId; readonly expiresAt: string | null }
export interface SessionView {
  readonly resumeStep: SignupStepId
  readonly first: string
  readonly last: string | null
  readonly username: string | null
  readonly expiresAt: string | null
}
export type BirthdayResult = { readonly kind: 'ok'; readonly ageGroup: 'minor' | 'adult' } | { readonly kind: 'blocked' }
/** The usual AuthResponse (tokens, user) plus where the person goes next. Handed whole to the session code; never inspected here. */
export interface CompleteResult { readonly auth: Record<string, unknown>; readonly nextStep: string }

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const text = (v: unknown): string | null => (typeof v === 'string' ? v : null)

const SEG = '/api/v1/signup'

export function createSignupApi(transport: Transport) {
  async function run<T>(method: Method, path: string, body: unknown, read: (json: unknown) => T | null): Promise<Res<T>> {
    let json: unknown
    try { json = await transport.call(method, `${SEG}${path}`, body) } catch (e) { return bad(failureOf(e)) }
    const value = read(json)
    return value === null ? bad(MALFORMED) : good(value)
  }
  const enc = encodeURIComponent

  return {
    /** Step 1. The same answer for known and unknown numbers. `resendAfterMs` drives the timer on the code screen. */
    sendCode: (a: { phone: string; region: string; device: string }) =>
      run('POST', '/phone', { phone: a.phone, region: a.region, device: a.device }, j => {
        const o = obj(j)
        return o && o.sent === true && typeof o.resendAfterMs === 'number' ? { resendAfterMs: Math.max(0, o.resendAfterMs) } : null
      }),

    /** Step 2. `code` may hold spaces or Arabic-Indic digits; the server cleans it. */
    verifyCode: (a: { phone: string; region: string; code: string; device: string }) =>
      run<VerifyResult>('POST', '/otp/verify', a, j => {
        const o = obj(j)
        if (!o) return null
        if (o.accountExists === true) return { kind: 'exists' }
        const id = text(o.sessionId), step = text(o.resumeStep)
        return id && step && RESUME.has(step) ? { kind: 'session', sessionId: id, resumeStep: step as SignupStepId, expiresAt: text(o.expiresAt) } : null
      }),

    /** Resume. 410 SIGNUP_SESSION_EXPIRED when it has timed out. No birth date is ever returned. */
    getSession: (sessionId: string) =>
      run<SessionView>('GET', `/session/${enc(sessionId)}`, undefined, j => {
        const o = obj(j)
        const step = text(o?.resumeStep)
        return o && step && RESUME.has(step)
          ? { resumeStep: step as SignupStepId, first: text(o.first) ?? '', last: text(o.last) || null, username: text(o.username) || null, expiresAt: text(o.expiresAt) }
          : null
      }),

    /** "Wrong number?" and "Start over". 204. */
    deleteSession: (sessionId: string) => run<true>('DELETE', `/session/${enc(sessionId)}`, undefined, () => true),

    saveName: (a: { sessionId: string; first: string; last?: string | null }) =>
      run('PUT', '/name', a.last ? { sessionId: a.sessionId, first: a.first, last: a.last } : { sessionId: a.sessionId, first: a.first }, j => {
        const o = obj(j)
        return o && o.ok === true ? { full: text(o.full) ?? a.first } : null
      }),

    /** `birthDate` is 'YYYY-MM-DD'. The server decides the age; `blocked` means under 13 (the session is gone). */
    saveBirthday: (a: { sessionId: string; birthDate: string }) =>
      run<BirthdayResult>('PUT', '/birthday', a, j => {
        const o = obj(j)
        if (!o) return null
        if (o.blocked === 'underage') return { kind: 'blocked' }
        return o.ok === true && (o.ageGroup === 'minor' || o.ageGroup === 'adult') ? { kind: 'ok', ageGroup: o.ageGroup } : null
      }),

    /** One call for the typed name plus up to 6 suggestions (at most 7 candidates). */
    checkUsernames: (a: { sessionId: string; candidates: readonly string[] }) =>
      run<UsernameCheck>('POST', '/check-username', { sessionId: a.sessionId, candidates: a.candidates.slice(0, 7) }, j => {
        const o = obj(j)
        if (!o || !Array.isArray(o.unavailable) || !Array.isArray(o.suggestions)) return null
        return {
          unavailable: o.unavailable.flatMap(u => { const r = obj(u); const name = text(r?.username); return name ? [{ username: name, why: text(r?.why) ?? 'taken' }] : [] }),
          suggestions: o.suggestions.filter((s): s is string => typeof s === 'string').slice(0, 6),
        }
      }),

    /** Holds the name for 10 minutes for this session. */
    saveUsername: (a: { sessionId: string; username: string }) =>
      run('PUT', '/username', a, j => {
        const o = obj(j)
        return o && o.ok === true ? { username: text(o.username) ?? a.username, expiresAt: text(o.expiresAt) } : null
      }),

    /** Step 6. The account is created here. A 409 (username or phone) keeps the session. */
    complete: (a: { sessionId: string; password: string; locale: string }) =>
      run<CompleteResult>('POST', '/complete', a, j => {
        const o = obj(j)
        return o && (typeof o.accessToken === 'string' || typeof o.token === 'string') ? { auth: o, nextStep: text(o.nextStep) ?? 'interests' } : null
      }),
  }
}

export type SignupApi = ReturnType<typeof createSignupApi>
