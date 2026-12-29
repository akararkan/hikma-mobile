/* React bindings for the gate's shared state and the "a sheet is open over the reel" tokens. */
import React from 'react'
import { gateSnapshot, subscribeGate } from '../lib/gateBus'
import type { GateView } from '../lib/gateState'
import { overlayStore } from '../lib/overlayStore'

/** The gate sheet that is open right now, or null. */
export function useGateState(): GateView | null {
  return React.useSyncExternalStore(subscribeGate, gateSnapshot, gateSnapshot)
}

/** True while any guest sheet (gate, nudge, settings) is open: the reel pager pauses on it. */
export function useOverlayOpen(): boolean {
  return React.useSyncExternalStore(overlayStore.subscribe, overlayStore.isHeld, overlayStore.isHeld)
}

/** A sheet calls this with its `visible`: while it is true, the reels under it are held. */
export function useOverlayHold(visible: boolean): void {
  const id = React.useId()
  React.useEffect(() => {
    if (!visible) return
    overlayStore.acquire(id)
    return () => overlayStore.release(id)
  }, [visible, id])
}
