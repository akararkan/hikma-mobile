/* =========================================================
   Viewer preferences that live on the device (Reels Viewer
   §5.1 P2/P3, §6): auto-scroll after the end (default OFF —
   owner decision 7: a reel LOOPS unless the viewer opts in),
   playback speed, Data saver, captions, and picture in picture
   when leaving the app (P3, default OFF).

   A tiny external store (useSyncExternalStore) so every
   mounted card and the More sheet agree without a provider.
   ========================================================= */
import React from 'react'
import { storage } from '@/shared/storage/storage'

export type ReelSpeed = 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2
export const REEL_SPEEDS: ReelSpeed[] = [0.5, 0.75, 1, 1.25, 1.5, 2]

export interface ReelPrefs {
  autoScroll: boolean
  speed: ReelSpeed
  dataSaver: boolean
  captions: boolean
  /** Enter picture in picture automatically when the app goes to the background. */
  autoPip: boolean
}

const KEY = 'nb_reel_viewer_prefs_v1'
const DEFAULTS: ReelPrefs = { autoScroll: false, speed: 1, dataSaver: false, captions: false, autoPip: false }

function load(): ReelPrefs {
  try {
    const raw = storage.getItem(KEY)
    if (!raw) return DEFAULTS
    const p = JSON.parse(raw)
    return {
      autoScroll: !!p.autoScroll,
      speed: (REEL_SPEEDS as number[]).includes(p.speed) ? p.speed : 1,
      dataSaver: !!p.dataSaver,
      captions: !!p.captions,
      autoPip: !!p.autoPip,
    }
  } catch { return DEFAULTS }
}

let state: ReelPrefs = load()
const subs = new Set<() => void>()

export function getReelPrefs(): ReelPrefs { return state }

export function setReelPrefs(patch: Partial<ReelPrefs>): void {
  state = { ...state, ...patch }
  try { storage.setItem(KEY, JSON.stringify(state)) } catch { /* memory still holds it */ }
  for (const s of subs) s()
}

export function useReelPrefs(): ReelPrefs {
  return React.useSyncExternalStore(
    cb => { subs.add(cb); return () => { subs.delete(cb) } },
    () => state,
    () => state,
  )
}
