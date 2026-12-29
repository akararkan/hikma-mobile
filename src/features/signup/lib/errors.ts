/* =========================================================
   Server and rule codes → one friendly sentence.

   A person never sees a code. Every answer the server can give
   (docs/signup/API.md) and every refusal signup-core can give
   (names, username, password, birth date, the OTP limit reason)
   maps to a key in lib/strings.ts here; lib/__tests__/errors.test.mjs
   proves none is missing, and reads signup-core's own source so a
   NEW code added there fails the test until it has a sentence.

   Pure: no React, no network. Nothing here ever receives or returns
   a phone number, a code, a birth date or a password.
   ========================================================= */
import { hasSignupKey, type SignupCountKey, type SignupKey } from './strings.ts'

/** A sentence to show: a key, a count for plural keys, and how long to wait when the server said so. */
export interface Msg {
  readonly key: SignupKey | SignupCountKey
  readonly count?: number
  readonly retryAfterMs?: number
}

/** What a failed call looks like to a screen. `offline` = no answer at all. */
export type SignupFailure =
  | { readonly kind: 'offline' }
  | { readonly kind: 'api'; readonly status: number; readonly code: string; readonly details: Readonly<Record<string, unknown>> | null }

/** Every errorCode in docs/signup/API.md. A new one added there belongs here too (the test lists them). */
export const API_ERROR_CODES = [
  'SIGNUP_PHONE_INVALID', 'SIGNUP_COUNTRY_UNSUPPORTED', 'SIGNUP_RATE_LIMITED', 'SIGNUP_CODE_INVALID', 'SIGNUP_BLOCKED',
  'SIGNUP_SESSION_EXPIRED', 'SIGNUP_NAME_INVALID', 'SIGNUP_BIRTHDATE_INVALID', 'SIGNUP_USERNAME_INVALID',
  'SIGNUP_USERNAME_UNAVAILABLE', 'SIGNUP_PASSWORD_INVALID', 'SIGNUP_PHONE_TAKEN', 'SIGNUP_STEP_ORDER',
] as const
export type ApiErrorCode = (typeof API_ERROR_CODES)[number]

/** The `why` values of decideOtpSend (signup-core) that a 429 can carry. */
export const LIMIT_WHYS = ['country', 'locked', 'too_soon', 'number_hour', 'number_day', 'ip', 'device', 'country_budget'] as const

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** `details.code` when the server gave one ("first:too_long" → "too_long"; the field part is read by nameFieldOf). */
function subCode(f: Extract<SignupFailure, { kind: 'api' }>): string {
  const raw = str(f.details?.code)
  const i = raw.indexOf(':')
  return i >= 0 ? raw.slice(i + 1) : raw
}

/** Which name box a "first:too_long" style code belongs to. */
export function nameFieldOf(f: SignupFailure): 'first' | 'last' | null {
  if (f.kind !== 'api') return null
  const raw = str(f.details?.code)
  return raw.startsWith('first:') ? 'first' : raw.startsWith('last:') ? 'last' : null
}

function pick(prefix: string, code: string, fallback: SignupKey): SignupKey {
  const key = `${prefix}.${code}`
  return hasSignupKey(key) ? key : fallback
}

/** The sentence for a code from signup-core's name check, e.g. "first:too_long" or "bad_char". */
export function nameMsg(code: string): Msg {
  const i = code.indexOf(':')
  return { key: pick('signup.name.err', i >= 0 ? code.slice(i + 1) : code, 'signup.name.err.generic') }
}
export const usernameMsg = (code: string): Msg => ({ key: pick('signup.username.err', code, 'signup.username.err.generic') })
export const passwordMsg = (code: string): Msg => ({ key: pick('signup.password.err', code, 'signup.password.err.generic') })
export const birthdayMsg = (code: string): Msg => ({ key: pick('signup.birthday.err', code, 'signup.err.generic') })

/** The sentence for an "I won't send another code" reason (decideOtpSend's `why`). */
export function limitMsg(why: string, retryAfterMs?: number): Msg {
  const key = `signup.limit.${why}`
  const msg: Msg = { key: hasSignupKey(key) ? key : 'signup.limit.default' }
  return retryAfterMs !== undefined && retryAfterMs > 0 ? { ...msg, retryAfterMs } : msg
}

/** One failed call → one sentence. Total: always answers, never throws, never echoes the server's own text. */
export function describeFailure(f: SignupFailure): Msg {
  if (f.kind === 'offline') return { key: 'signup.err.offline' }
  switch (f.code) {
    case 'SIGNUP_PHONE_INVALID':
      return { key: subCode(f) === 'not_mobile' ? 'signup.phone.err.not_mobile' : 'signup.phone.err.invalid' }
    case 'SIGNUP_COUNTRY_UNSUPPORTED': return { key: 'signup.phone.err.country' }
    case 'SIGNUP_RATE_LIMITED': return limitMsg(str(f.details?.why), num(f.details?.retryAfterMs))
    case 'SIGNUP_CODE_INVALID': {
      const left = num(f.details?.attemptsLeft)
      return left !== undefined && left >= 0 ? { key: 'signup.code.err.attemptsLeft', count: left } : { key: 'signup.code.err.invalid' }
    }
    case 'SIGNUP_BLOCKED': return { key: 'signup.err.blocked' }
    case 'SIGNUP_SESSION_EXPIRED': return { key: 'signup.err.expired' }
    case 'SIGNUP_NAME_INVALID': return nameMsg(str(f.details?.code))
    case 'SIGNUP_BIRTHDATE_INVALID': return birthdayMsg(subCode(f))
    case 'SIGNUP_USERNAME_INVALID': return usernameMsg(subCode(f))
    case 'SIGNUP_USERNAME_UNAVAILABLE': return { key: 'signup.username.unavailable' }
    case 'SIGNUP_PASSWORD_INVALID': return passwordMsg(subCode(f))
    case 'SIGNUP_PHONE_TAKEN': return { key: 'signup.err.phoneTaken' }
    case 'SIGNUP_STEP_ORDER': return { key: 'signup.err.stepOrder' }
    default: {
      if (f.status !== 429) return { key: 'signup.err.generic' }
      const wait = num(f.details?.retryAfterMs)
      return wait ? { key: 'signup.limit.default', retryAfterMs: wait } : { key: 'signup.limit.default' }
    }
  }
}

/** True for the answers that mean "start over from the phone step". */
export const isExpired = (f: SignupFailure): boolean => f.kind === 'api' && (f.code === 'SIGNUP_SESSION_EXPIRED' || f.status === 410)
/** True for the neutral "You can't create an account yet" answer. */
export const isBlocked = (f: SignupFailure): boolean => f.kind === 'api' && f.code === 'SIGNUP_BLOCKED'
/** True when the server says "that step is not next" (the app re-reads the session and moves on). */
export const isStepOrder = (f: SignupFailure): boolean => f.kind === 'api' && f.code === 'SIGNUP_STEP_ORDER'
