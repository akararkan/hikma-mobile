/* =========================================================
   Camera preference: "Save selfies as previewed"
   (docs/fixes/BRIEF.md §4.3 step 5, decision 1). Default OFF:
   a saved selfie is NOT mirrored (how other people see you),
   like the iPhone default. ON: saved exactly as the mirrored
   preview, like Samsung's option. Never touches the back
   camera (planCapture). Kept on this device, and forgotten on
   sign-out like the other per-account device settings.
   ========================================================= */
import React from 'react'
import { storage } from '@/shared/storage/storage'
import { on, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents'

const KEY = 'nibras.camera.saveSelfiesAsPreviewed'
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(l => l())

on(PRIVATE_DATA_CLEARED, () => { try { storage.removeItem(KEY) } catch { /* ignore */ } notify() })

export function saveSelfiesAsPreviewed(): boolean {
  try { return storage.getItem(KEY) === '1' } catch { return false }
}

export function setSaveSelfiesAsPreviewed(on: boolean): void {
  try { if (on) storage.setItem(KEY, '1'); else storage.removeItem(KEY) } catch { /* the default still applies */ }
  notify()
}

export function useSaveSelfiesAsPreviewed(): boolean {
  return React.useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
    saveSelfiesAsPreviewed,
    () => false,
  )
}
