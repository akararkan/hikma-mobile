/* =========================================================
   ONE shared minute clock for every visible relative date
   (Reels Viewer §4.4): a single interval for the whole app,
   started by the first subscriber and stopped by the last,
   plus an immediate tick whenever the app comes back to the
   foreground — so "4m" never sits stale after a lock screen.

   Returns the SERVER-adjusted now (serverClock), which is what
   publishLabel expects.
   ========================================================= */
import React from 'react'
import { AppState } from 'react-native'
import { serverNow } from '@/shared/lib/serverClock'

type Listener = (now: number) => void
const listeners = new Set<Listener>()
let timer: ReturnType<typeof setInterval> | null = null
let appStateSub: { remove: () => void } | null = null
let current = serverNow()

function broadcast() {
  current = serverNow()
  for (const l of listeners) l(current)
}

function start() {
  if (timer) return
  timer = setInterval(broadcast, 60_000)
  appStateSub = AppState.addEventListener('change', s => { if (s === 'active') broadcast() })
}

function stop() {
  if (timer) clearInterval(timer)
  timer = null
  appStateSub?.remove()
  appStateSub = null
}

/** Server-adjusted "now", re-rendering the caller once a minute (shared timer). */
export function useMinuteTick(): number {
  const [now, setNow] = React.useState(() => serverNow())
  React.useEffect(() => {
    listeners.add(setNow)
    start()
    /* The value may have moved while this screen was elsewhere — one shared
       broadcast refreshes this subscriber (and is harmless for the rest). */
    broadcast()
    return () => {
      listeners.delete(setNow)
      if (!listeners.size) stop()
    }
  }, [])
  return now
}

/** Force a refresh (e.g. the reels screen regained focus). */
export function refreshMinuteTick(): void { broadcast() }

export function lastTick(): number { return current }
