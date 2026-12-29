/* =========================================================
   useReelNudge: count reels, and ask for the soft nudge when the
   rules say so (docs/guest/BRIEF.md 4.5).

   A reel counts after it has been the visible one for 1,500 ms
   (`countsAsView`). The first nudge comes after 8 counted reels,
   then every 10 (never within 3 minutes of the last), every 20
   after 3 dismissals; the counters reset each local day and live
   only on this device (lib/nudgeStore.ts). There is no timer that
   shows the sheet and nothing runs on launch: only a reel that has
   really been watched can ask.
   ========================================================= */
import React from 'react'
import { REEL_VIEW_MIN_MS } from '@nibras/guest-core'
import { nudgeStore } from '../lib/deviceStores'
import { openNudgeGate } from '../lib/gateActions'

/**
 * @param activeId the reel on screen (null = none)
 * @param running false while the screen is not focused, the app is in the background or a sheet is open: nothing counts then
 * @param currentCore the core path to come back to after sign-up
 */
export function useReelNudge(activeId: string | null, running: boolean, currentCore: () => string): void {
  const counted = React.useRef(new Set<string>())
  const coreRef = React.useRef(currentCore)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: the timer callback must read the newest path
  coreRef.current = currentCore

  React.useEffect(() => {
    if (!activeId || !running || counted.current.has(activeId)) return
    const id = activeId
    const timer = setTimeout(() => {
      counted.current.add(id)
      if (nudgeStore.countView() === 'soft') openNudgeGate(coreRef.current())
    }, REEL_VIEW_MIN_MS)
    return () => clearTimeout(timer)
  }, [activeId, running])
}
