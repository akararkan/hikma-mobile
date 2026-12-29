/* =========================================================
   The pending-follow-requests badge (PRIVATE_ACCOUNTS.md §5:
   GET /users/me/follow-requests/count). One read per session,
   refreshed when the inbox changes something or a FOLLOW_REQUEST
   notification arrives. An older server (404) → 0, quietly.
   ========================================================= */
import React from 'react'
import { api } from '@/shared/api'
import { on, AUTH_EXPIRED, SIGNED_OUT } from '@/shared/platform/appEvents'

let count: number | null = null
let inflight: Promise<void> | null = null
const subs = new Set<() => void>()
const emit = () => { for (const s of subs) s() }

function load(force = false): void {
  if (inflight || (!force && count != null)) return
  inflight = api.users.followRequestsCount()
    .then(n => { count = n })
    .catch(() => { count = count ?? 0 })
    .finally(() => { inflight = null; emit() })
}

/** Call after approve / decline / approve-all, or when a FOLLOW_REQUEST notification lands. */
export function noteFollowRequestsChanged(): void { load(true) }

export function useFollowRequestsCount(enabled = true): number {
  const n = React.useSyncExternalStore(
    cb => { subs.add(cb); return () => { subs.delete(cb) } },
    () => count ?? 0,
    () => count ?? 0,
  )
  React.useEffect(() => { if (enabled) load(false) }, [enabled])
  return n
}

const reset = () => { count = null; inflight = null; emit() }
on(AUTH_EXPIRED, reset)
on(SIGNED_OUT, reset)
