/* =========================================================
   "An update sheet is open over the screen" (docs/update/BRIEF.md 4.8:
   the reel video pauses while the sheet is open and resumes when it
   closes). The reel pager reads it next to its own `held` prop.

   A boolean in a tiny store, written by the update host only.
   ========================================================= */
import React from 'react'

let open = false
const listeners = new Set<() => void>()

export const updateSheetOpen = {
  set(value: boolean): void {
    if (open === value) return
    open = value
    for (const l of [...listeners]) { try { l() } catch { /* a bad listener must not stop the rest */ } }
  },
  get: (): boolean => open,
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } },
}

/** True while an update sheet or the force screen is up. */
export function useUpdateSheetOpen(): boolean {
  return React.useSyncExternalStore(updateSheetOpen.subscribe, updateSheetOpen.get, updateSheetOpen.get)
}
