/* =========================================================
   useGuestWatch: remember, ON THIS DEVICE, which reels the guest
   watched and for how long (docs/guest/BRIEF.md 4.6 step 5), so
   "Use what I watched" can pre-select topics after sign-up.
   Nothing here is sent anywhere, and no request is made.
   ========================================================= */
import React from 'react'
import { watchStore } from '../lib/deviceStores'

/** A reel's length when the server did not say: long enough that watching half of it means something. */
const UNKNOWN_DURATION_MS = 20_000

export interface WatchedReel { id: string; tags: readonly string[]; durationMs: number | null }

export function useGuestWatch(active: WatchedReel | null, running: boolean): void {
  const since = React.useRef<number | null>(null)
  const current = React.useRef<WatchedReel | null>(null)

  const flush = React.useCallback(() => {
    const reel = current.current
    const start = since.current
    since.current = null
    if (!reel || start === null) return
    watchStore.record(reel.tags, Date.now() - start, reel.durationMs ?? UNKNOWN_DURATION_MS)
  }, [])

  React.useEffect(() => {
    current.current = active
    if (!active || !running) return
    since.current = Date.now()
    return flush
  }, [active, running, flush])
}
