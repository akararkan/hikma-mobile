/* =========================================================
   Auth — query keys + hooks over the shared TanStack Query
   wrappers. The hooks call the use cases with the live gateway
   (`api.auth`, resolved lazily so composition can run first) and
   keep every cache entry that depends on "who is signed in" honest.

   Network policy: credential mutations use `networkMode: 'always'`
   so an offline attempt fails fast with the offline copy instead of
   sitting paused behind a spinner for ever.
   ========================================================= */
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiMutation, useApiQuery } from '@/shared/query/hooks'
import type { LoginInput, RegisterInput } from '../types'
import {
  changePassword, completeTwoFactor, restoreSession, signIn, signUp,
  type ChangePasswordOutcome, type RestoreOutcome, type SignInOutcome, type SignUpOutcome, type TwoFactorOutcome,
} from '../services/useCases'

export const authKeys = {
  all: ['auth'] as const,
  me: () => ['auth', 'me'] as const,
  restore: () => ['auth', 'restore'] as const,
}

/** The signed-in user (GET /users/me). `data` is null until loaded or when signed out. */
export function useMe(options: { enabled?: boolean } = {}) {
  return useApiQuery(authKeys.me(), () => api.auth.me(), { staleTime: 60_000, retry: false, ...options })
}

/** One-shot boot probe: signedIn / signedOut / offline (see `restoreSession`). */
export function useRestoreSession(options: { enabled?: boolean } = {}) {
  return useApiQuery<RestoreOutcome>(authKeys.restore(), () => restoreSession(api.auth), {
    staleTime: Infinity, gcTime: 0, retry: false, ...options,
  })
}

/** Leg one of sign-in. `run(input)` resolves with a `SignInOutcome` — it never rejects for API errors. */
export function useSignIn() {
  const qc = useQueryClient()
  return useApiMutation<LoginInput, SignInOutcome>(input => signIn(api.auth, input), {
    networkMode: 'always',
    onSuccess: out => { if (out.status === 'signedIn') void qc.invalidateQueries({ queryKey: authKeys.all }) },
  })
}

/** Leg two (TOTP or recovery code). */
export function useCompleteTwoFactor() {
  const qc = useQueryClient()
  return useApiMutation<{ mfaToken: string; code: string }, TwoFactorOutcome>(
    input => completeTwoFactor(api.auth, input),
    {
      networkMode: 'always',
      onSuccess: out => { if (out.status === 'signedIn') void qc.invalidateQueries({ queryKey: authKeys.all }) },
    },
  )
}

export function useSignUp() {
  const qc = useQueryClient()
  return useApiMutation<RegisterInput, SignUpOutcome>(input => signUp(api.auth, input), {
    networkMode: 'always',
    onSuccess: out => { if (out.status === 'created') void qc.invalidateQueries({ queryKey: authKeys.all }) },
  })
}

export function useChangePassword() {
  return useApiMutation<{ currentPassword: string; newPassword: string; confirm?: string }, ChangePasswordOutcome>(
    input => changePassword(api.auth, input),
    { networkMode: 'always' },
  )
}

/** Sign out (this device, or every device). Drops the ENTIRE query cache on success:
 *  nothing fetched for one account may be visible to the next. */
export function useSignOut() {
  const qc = useQueryClient()
  return useApiMutation<{ everywhere?: boolean } | void, void>(
    async vars => { await (vars && vars.everywhere ? api.auth.logoutAll() : api.auth.logout()) },
    { networkMode: 'always', onSettled: () => { qc.clear() } },
  )
}
