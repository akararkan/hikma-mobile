/* =========================================================
   Auth — in-memory mock adapter (`auth`).

   A tiny identity provider seeded with three accounts:

     amina.tahir   / Passw0rd!   ordinary sign-in
     karwan.ali    / Passw0rd!   2FA ON — TOTP code 123456, or a
                                 single-use recovery code
     nadir.rashid  / Passw0rd!   disabled (AUTH_ACCOUNT_DISABLED)

   Mirrors the real two-leg login: leg one returns
   `{ mfaRequired: true, mfaToken, expiresIn }` and stores
   nothing; leg two burns the challenge after 5 wrong codes.
   Errors are `ApiError`s carrying the backend's machine codes.
   No network, no src/mocks, no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { makeUser, type SeedPerson } from '@/features/profiles/services/mock'
import type { User } from '@/features/profiles/types'
import type { AuthGateway, LoginResult } from '../types'

const MOCK_PASSWORD = 'Passw0rd!'
const MOCK_TOTP = '123456'
const MAX_MFA_ATTEMPTS = 5

interface Account {
  user: User
  password: string
  email: string
  mfa: boolean
  recoveryCodes: string[]
  status: 'ACTIVE' | 'DISABLED' | 'LOCKED'
}

const err = (status: number, code: string, message: string, extra?: Record<string, any>) =>
  new ApiError(status, code, message, { errorCode: code, message, ...extra })

const person = (id: string, fname: string, lname: string, username: string): SeedPerson => ({
  id, fname, lname, username, role: 'USER', bio: '', followerBase: 0, followingBase: 0,
  counts: { posts: 0, reels: 0, research: 0, questions: 0 },
})

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

export function createMockGateways(): Partial<Gateways> {
  const accounts: Account[] = [
    { user: makeUser({ ...person('u-amina', 'Amina', 'Tahir', 'amina.tahir'), role: 'SCHOLAR' }), password: MOCK_PASSWORD, email: 'a.tahir@example.test', mfa: false, recoveryCodes: [], status: 'ACTIVE' },
    { user: makeUser({ ...person('u-karwan', 'Karwan', 'Ali', 'karwan.ali'), role: 'RESEARCHER' }), password: MOCK_PASSWORD, email: 'karwan@example.test', mfa: true, recoveryCodes: ['rec-1111-aaaa', 'rec-2222-bbbb'], status: 'ACTIVE' },
    { user: makeUser(person('u-nadir', 'Nadir', 'Rashid', 'nadir.rashid')), password: MOCK_PASSWORD, email: 'nadir@example.test', mfa: false, recoveryCodes: [], status: 'DISABLED' },
  ]

  const challenges = new Map<string, { accountIdx: number; attempts: number; expiresAt: number }>()
  let signedInAs: Account | null = null
  let refreshCounter = 0
  let seq = 1

  const findByIdentifier = (raw: string) => {
    const id = raw.trim().toLowerCase()
    return accounts.find(a => a.user.handle.toLowerCase() === id || a.email.toLowerCase() === id)
  }

  const session = (a: Account): LoginResult => {
    signedInAs = a
    return { token: `mock-access-${a.user.id}-${seq++}`, user: clone(a.user), expiresIn: 900 }
  }

  const auth: AuthGateway = {
    async login({ identifier, username, email, password }) {
      const loginId = (identifier || username || email || '').trim()
      const acct = loginId ? findByIdentifier(loginId) : undefined
      if (!acct || acct.password !== password) {
        throw err(401, 'AUTH_INVALID_CREDENTIALS', 'Incorrect username or password.')
      }
      if (acct.status === 'DISABLED') throw err(403, 'AUTH_ACCOUNT_DISABLED', 'This account has been disabled.')
      if (acct.status === 'LOCKED') throw err(423, 'AUTH_ACCOUNT_LOCKED', 'This account is temporarily locked.')
      if (acct.mfa) {
        const mfaToken = `mock-mfa-${seq++}`
        challenges.set(mfaToken, { accountIdx: accounts.indexOf(acct), attempts: 0, expiresAt: Date.now() + 300_000 })
        return { mfaRequired: true, mfaToken, expiresIn: 300, token: '', user: null }
      }
      return session(acct)
    },

    async loginTwoFactor({ mfaToken, code }) {
      const ch = challenges.get(mfaToken)
      if (!ch || ch.expiresAt < Date.now()) {
        challenges.delete(mfaToken)
        throw err(401, 'MFA_CHALLENGE_INVALID', 'That sign-in request is no longer valid. Please start again.')
      }
      const acct = accounts[ch.accountIdx]
      const typed = String(code || '').trim()
      if (typed === MOCK_TOTP) {
        challenges.delete(mfaToken)
        return session(acct)
      }
      const rec = acct.recoveryCodes.indexOf(typed)
      if (rec >= 0) {
        acct.recoveryCodes.splice(rec, 1)         // single-use
        challenges.delete(mfaToken)
        return session(acct)
      }
      ch.attempts += 1
      if (ch.attempts >= MAX_MFA_ATTEMPTS) {
        challenges.delete(mfaToken)
        throw err(401, 'MFA_TOO_MANY_ATTEMPTS', 'Too many incorrect codes. Please sign in again.')
      }
      throw err(401, 'MFA_CODE_INVALID', 'That code is incorrect. Please try again.')
    },

    /* The phone sign-up has no mock server; a response handed in is taken at face value. */
    adoptAuthResponse(res: Record<string, any>) {
      return { token: String(res?.accessToken ?? res?.token ?? ''), user: (res?.user ?? null) as User | null, expiresIn: (res?.expiresIn ?? null) as number | null }
    },

    async register({ fname, lname, full, handle, username, email, password }) {
      if ((!fname || !lname) && full) {
        const parts = full.trim().split(/\s+/)
        fname = fname || parts[0] || ''
        lname = lname || parts.slice(1).join(' ') || parts[0] || ''
      }
      const un = (username || handle || '').trim()
      const fieldErrors: { field: string; message: string }[] = []
      if (!/^[a-z0-9._-]{3,30}$/i.test(un)) fieldErrors.push({ field: 'username', message: 'Use 3–30 letters, numbers, dots or underscores.' })
      if (!/^\S+@\S+\.\S+$/.test(email || '')) fieldErrors.push({ field: 'email', message: 'Enter a valid email address.' })
      if (!password || password.length < 8) fieldErrors.push({ field: 'password', message: 'Password must be at least 8 characters.' })
      if (fieldErrors.length) throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors })
      if (accounts.some(a => a.user.handle.toLowerCase() === un.toLowerCase())) {
        throw err(409, 'USER_DUPLICATE', 'That username is already taken.', { details: { field: 'username' } })
      }
      if (accounts.some(a => a.email.toLowerCase() === email.toLowerCase())) {
        throw err(409, 'USER_DUPLICATE', 'An account with that email already exists.', { details: { field: 'email' } })
      }
      const acct: Account = {
        user: { ...makeUser(person(`u-new-${seq++}`, fname || '', lname || '', un)), email },
        password, email, mfa: false, recoveryCodes: [], status: 'ACTIVE',
      }
      accounts.push(acct)
      return session(acct)
    },

    async acceptInvite({ token, fname, lname, username, password }) {
      if (token !== 'invite-valid') throw err(400, 'INVITE_INVALID', 'This invitation is no longer valid.')
      if (accounts.some(a => a.user.handle.toLowerCase() === username.toLowerCase())) {
        throw err(409, 'USER_DUPLICATE', 'That username is already taken.', { details: { field: 'username' } })
      }
      const acct: Account = {
        user: { ...makeUser(person(`u-invited-${seq++}`, fname || '', lname || '', username)), emailVerified: true },
        password, email: `${username}@invited.example.test`, mfa: false, recoveryCodes: [], status: 'ACTIVE',
      }
      accounts.push(acct)
      return clone(acct.user)           // a UserResponse — no tokens, caller routes to sign-in
    },

    async refresh() {
      if (!signedInAs) {
        const e: any = new Error('Session refresh failed')
        e.code = 'AUTH_REFRESH_INVALID'
        throw e
      }
      refreshCounter += 1
      return { accessToken: `mock-access-${signedInAs.user.id}-r${refreshCounter}`, refreshToken: `mock-refresh-${refreshCounter}`, tokenType: 'Bearer', expiresIn: 900 }
    },

    async me() {
      if (!signedInAs) throw err(401, 'AUTH_REQUIRED', 'Please sign in to continue.')
      return clone(signedInAs.user)
    },

    async logout() { signedInAs = null },
    async logoutAll() { signedInAs = null },

    async changePassword(currentPassword, newPassword) {
      if (!signedInAs) throw err(401, 'AUTH_REQUIRED', 'Please sign in to continue.')
      if (signedInAs.password !== currentPassword) throw err(400, 'PASSWORD_CURRENT_INVALID', 'Your current password is incorrect.')
      if (!newPassword || newPassword.length < 8) {
        throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'newPassword', message: 'Password must be at least 8 characters.' }] })
      }
      signedInAs.password = newPassword
      refreshCounter += 1
      return { accessToken: `mock-access-${signedInAs.user.id}-pw${refreshCounter}`, refreshToken: `mock-refresh-${refreshCounter}`, tokenType: 'Bearer', expiresIn: 900 }
    },
  }

  return { auth }
}
