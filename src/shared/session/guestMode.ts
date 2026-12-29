/* =========================================================
   Guest mode, the facts the shell needs.

   1. The SERVER switch: `GET /api/v1/app/config` carries `guestMode`.
      It is read once per run and kept in memory only (never stored:
      a build that cannot reach the server falls back to today's
      launch, and the kill switch works on the next start). The
      launch never waits for it longer than GUEST_CONFIG_WAIT_MS.
   2. Whether THIS person is a guest right now: guest mode is on,
      the session is ready, and there is no token.
   ========================================================= */
import React from 'react'
import { api } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'

/** The launch waits at most this long for the config answer (docs/guest: "must not block launch more than 1.5 s"). */
export const GUEST_CONFIG_WAIT_MS = 1500
const RETRY_AFTER_MS = 8000

interface State { on: boolean; settled: boolean }
let state: State = { on: false, settled: false }
let inflight: Promise<void> | null = null
let failedAt = 0
let waitTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function put(next: State): void {
  if (next.on === state.on && next.settled === state.settled) return
  state = next
  for (const l of [...listeners]) { try { l() } catch { /* one bad listener must not stop the rest */ } }
}

/** Ask the server once (single flight). Never throws and never blocks anything past the wait cap. */
export function loadGuestModeFlag(): void {
  if (inflight || (state.settled && state.on)) return
  if (failedAt && Date.now() - failedAt < RETRY_AFTER_MS) return
  if (!state.settled && !waitTimer) waitTimer = setTimeout(() => { waitTimer = null; put({ ...state, settled: true }) }, GUEST_CONFIG_WAIT_MS)
  inflight = (async () => {
    try {
      const cfg: any = await api.settings.app.config()
      failedAt = 0
      put({ on: cfg?.guestMode === true, settled: true })
    } catch {
      failedAt = Date.now()
      put({ on: false, settled: true })
    } finally {
      inflight = null
    }
  })()
}

/** Test and shell helper: set the flag by hand (memory only). */
export function setGuestModeFlag(on: boolean): void { put({ on, settled: true }) }
export const getGuestModeFlag = (): boolean => state.on
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const snapshot = (): State => state

/** `on` = the server says guests may browse. `settled` = the answer is in, or the wait cap passed. */
export function useGuestModeStatus(): State {
  const { ready, signedIn } = useAuth()
  /* Asked only while there is no session: a member never needs the answer (and the request is not made for them). */
  React.useEffect(() => { if (ready && !signedIn) loadGuestModeFlag() }, [ready, signedIn])
  return React.useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** A person with no session, while guest mode is on. */
export function useIsGuest(): boolean {
  const { ready, signedIn } = useAuth()
  const { on } = useGuestModeStatus()
  return on && ready && !signedIn
}
