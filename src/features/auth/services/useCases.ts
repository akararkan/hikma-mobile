/* =========================================================
   Auth — use cases.

   Plain functions that take the gateway contract as their FIRST
   argument (dependency injection) and return a discriminated
   outcome instead of throwing, so a screen switches on `status`
   and a unit test passes a mock gateway. No React, no navigation,
   no storage: the caller owns side effects (haptics, routing, the
   MFA challenge store).

   The error mapping is lifted from SignInScreen / TwoFactorScreen /
   SignUpPasswordScreen, where it used to live inline.
   ========================================================= */
import {
  codeOf, duplicateField, errorText, fieldErrorMap, isDuplicate, isMfaChallengeDead,
  isMfaCodeInvalid, isNetworkError,
} from '@/shared/api/errors.js'
import type { AuthGateway, LoginInput, LoginResult, RegisterInput } from '../types'
import type { User } from '@/features/profiles/types'

/* ---------- shared shapes ---------- */

export type FailureKind =
  | 'field'          // server rejected specific inputs — render `fieldErrors` inline
  | 'credentials'    // wrong identifier/password
  | 'account'        // disabled / locked / expired — point the user at help
  | 'duplicate'      // uniqueness collision (`field` says which input)
  | 'offline'        // no response at all — keep what was typed
  | 'unknown'

export interface Failure {
  kind: FailureKind
  code: string
  /** User-safe message (server copy for 4xx, offline copy for network errors). */
  message: string
  fieldErrors: Record<string, string>
  /** For `duplicate`: which input collided. */
  field: string | null
  /** The original error, for trace refs / logging. */
  error: unknown
}

const ACCOUNT_HELP_CODES = new Set([
  'AUTH_ACCOUNT_DISABLED', 'AUTH_ACCOUNT_LOCKED', 'AUTH_ACCOUNT_EXPIRED', 'AUTH_CREDENTIALS_EXPIRED',
])

export function isMfaChallenge(res: LoginResult | null | undefined): res is LoginResult & { mfaRequired: true; mfaToken: string } {
  return !!res?.mfaRequired
}

/** Classify any thrown error into the shape forms render. `rename` maps wire field
 *  names to form field names (the login endpoint calls the identifier `username`). */
export function toFailure(e: unknown, rename: Record<string, string> = {}): Failure {
  const code = codeOf(e)
  const fieldErrors = fieldErrorMap(e, rename) as Record<string, string>
  let kind: FailureKind = 'unknown'
  let field: string | null = null
  if (isNetworkError(e)) kind = 'offline'
  else if (isDuplicate(e)) { kind = 'duplicate'; field = duplicateField(e) }
  else if (code === 'VALIDATION_FAILED' && Object.keys(fieldErrors).length) kind = 'field'
  else if (ACCOUNT_HELP_CODES.has(code)) kind = 'account'
  else if (code === 'AUTH_INVALID_CREDENTIALS') kind = 'credentials'
  return { kind, code, message: errorText(e), fieldErrors, field, error: e }
}

/* ---------- sign in (both legs) ---------- */

export type SignInOutcome =
  | { status: 'signedIn'; token: string; user: User | null; expiresIn: number | null }
  | { status: 'mfaRequired'; mfaToken: string; expiresIn: number }
  | { status: 'failed'; failure: Failure }

/** Leg one. A 2FA account yields `mfaRequired` (park the challenge in memory only and
 *  collect a code); otherwise the driver has already stored the session. */
export async function signIn(gw: AuthGateway, input: LoginInput): Promise<SignInOutcome> {
  try {
    const res = await gw.login(input)
    if (isMfaChallenge(res)) {
      return { status: 'mfaRequired', mfaToken: res.mfaToken, expiresIn: Number(res.expiresIn) > 0 ? Number(res.expiresIn) : 300 }
    }
    return { status: 'signedIn', token: res.token, user: res.user, expiresIn: res.expiresIn }
  } catch (e) {
    /* The login endpoint names the identifier `username`; the form calls it `identifier`. */
    return { status: 'failed', failure: toFailure(e, { username: 'identifier' }) }
  }
}

export type TwoFactorOutcome =
  | { status: 'signedIn'; token: string; user: User | null; expiresIn: number | null }
  /** Wrong code but the challenge survives (server allows 5): clear the field, stay put. */
  | { status: 'retry'; message: string }
  /** Challenge burned or expired: back to the password screen with `message` as the notice. */
  | { status: 'restart'; message: string }
  | { status: 'failed'; failure: Failure }

/** Leg two. `code` is the 6-digit TOTP OR a recovery code — sent exactly as typed. */
export async function completeTwoFactor(
  gw: AuthGateway,
  input: { mfaToken: string; code: string },
): Promise<TwoFactorOutcome> {
  const code = String(input.code ?? '').trim()
  if (!code) return { status: 'retry', message: '' }
  try {
    const res = await gw.loginTwoFactor({ mfaToken: input.mfaToken, code })
    return { status: 'signedIn', token: res.token, user: res.user, expiresIn: res.expiresIn }
  } catch (e) {
    if (isMfaChallengeDead(e)) return { status: 'restart', message: errorText(e, 'That sign-in request is no longer valid. Please start again.') }
    if (isMfaCodeInvalid(e)) return { status: 'retry', message: errorText(e) }
    return { status: 'failed', failure: toFailure(e) }
  }
}

/* ---------- sign up ---------- */

/** The wizard step that owns each field, so a late server error routes back to it. */
export type SignUpStep = 'account' | 'password'

export type SignUpOutcome =
  | { status: 'created'; user: User | null }
  | { status: 'failed'; step: SignUpStep; failure: Failure }

export async function signUp(gw: AuthGateway, input: RegisterInput): Promise<SignUpOutcome> {
  try {
    const res = await gw.register(input)
    return { status: 'created', user: res.user }
  } catch (e) {
    const failure = toFailure(e)
    /* A collision or validation error about username/email belongs to the earlier step. */
    const earlier = failure.field === 'username' || failure.field === 'email'
      || !!failure.fieldErrors.username || !!failure.fieldErrors.email
    return { status: 'failed', step: earlier ? 'account' : 'password', failure }
  }
}

/* ---------- change password ---------- */

export type ChangePasswordOutcome =
  | { status: 'changed' }
  | { status: 'invalid'; fieldErrors: { currentPassword?: string; newPassword?: string; confirm?: string } }
  | { status: 'failed'; failure: Failure }

/** Validates locally first (no request for an obviously bad form); the server
 *  revokes every other session and the driver adopts the fresh pair for this one. */
export async function changePassword(
  gw: AuthGateway,
  input: { currentPassword: string; newPassword: string; confirm?: string },
): Promise<ChangePasswordOutcome> {
  const fieldErrors: { currentPassword?: string; newPassword?: string; confirm?: string } = {}
  if (!input.currentPassword) fieldErrors.currentPassword = 'Enter your current password.'
  if (!input.newPassword || input.newPassword.length < 8) fieldErrors.newPassword = 'Use at least 8 characters.'
  else if (input.newPassword === input.currentPassword) fieldErrors.newPassword = 'Choose a password you have not used here.'
  if (input.confirm !== undefined && input.confirm !== input.newPassword) fieldErrors.confirm = 'The passwords do not match.'
  if (Object.keys(fieldErrors).length) return { status: 'invalid', fieldErrors }
  try {
    await gw.changePassword(input.currentPassword, input.newPassword)
    return { status: 'changed' }
  } catch (e) {
    return { status: 'failed', failure: toFailure(e) }
  }
}

/* ---------- session restore ---------- */

export type RestoreOutcome =
  | { status: 'signedIn'; user: User }
  | { status: 'signedOut' }
  /** Could not reach the server — keep the stored session and retry later. */
  | { status: 'offline' }

/** Boot-time "who am I": a 401/404 means the stored session is dead; a network failure must NOT sign the user out. */
export async function restoreSession(gw: AuthGateway): Promise<RestoreOutcome> {
  try {
    const user = await gw.me()
    return user ? { status: 'signedIn', user } : { status: 'signedOut' }
  } catch (e) {
    return isNetworkError(e) ? { status: 'offline' } : { status: 'signedOut' }
  }
}
