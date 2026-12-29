/* =========================================================
   Auth — gateway contract (`auth`).

   Typed from ../services/auth.js. Login is TWO LEGS on 2FA
   accounts, so `login` returns a union discriminated by the
   presence of `mfaRequired` (omitted — never false — on an
   ordinary login).
   ========================================================= */
import type { User } from '@/features/profiles/types'

export interface LoginInput {
  /** Username OR email — passed through raw, never coerced. */
  identifier?: string
  username?: string
  email?: string
  password: string
}

export interface TwoFactorInput {
  mfaToken: string
  /** 6-digit authenticator code OR a recovery code, exactly as typed. */
  code: string
}

export interface RegisterInput {
  fname?: string
  lname?: string
  /** Full name — split into fname/lname when those are missing. */
  full?: string
  handle?: string
  username?: string
  email: string
  password: string
}

export interface AcceptInviteInput {
  token: string
  fname?: string
  lname?: string
  username: string
  password: string
}

/** What `login` resolves with. `mfaRequired` is present only on the first leg of a
 *  2FA login (then `token` is '' and `user` null); use `isMfaChallenge` to branch. */
export interface LoginResult {
  token: string
  user: User | null
  expiresIn: number | null
  mfaRequired?: boolean
  mfaToken?: string
  [key: string]: any
}

/** A completed sign-in (stored by the driver). */
export interface AuthSession {
  token: string
  user: User | null
  /** Access-token TTL in seconds, for proactive refresh scheduling. */
  expiresIn: number | null
  [key: string]: any
}

/** First leg of a 2FA login — nothing stored, a code is owed. */
export interface MfaChallengeResult extends LoginResult {
  mfaRequired: true
  mfaToken: string
  expiresIn: number
  token: ''
  user: null
}

/** Rotated pair (AuthResponse without `user`). */
export interface TokenPair {
  accessToken: string
  refreshToken?: string
  tokenType?: string
  expiresIn?: number
  [key: string]: any
}

export interface AuthGateway {
  login(input: LoginInput): Promise<LoginResult>
  loginTwoFactor(input: TwoFactorInput): Promise<LoginResult>
  register(input: RegisterInput): Promise<LoginResult>
  /** Store an AuthResponse minted by another endpoint (the phone sign-up's /signup/complete) exactly as login would. */
  adoptAuthResponse(res: Record<string, any>): AuthSession
  /** Redeem an admin-issued invite. Mints no tokens — route to sign-in next. */
  acceptInvite(input: AcceptInviteInput): Promise<User | null>
  /** Single-flight token rotation. Throws (with `code`) when the session is dead. */
  refresh(): Promise<TokenPair>
  me(): Promise<User | null>
  logout(): Promise<void>
  logoutAll(): Promise<void>
  /** Revokes every session but hands back a fresh pair that keeps THIS device in. */
  changePassword(currentPassword: string, newPassword: string): Promise<any>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    auth: AuthGateway
  }
}
