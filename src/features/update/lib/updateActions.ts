/* =========================================================
   What the Update button does (docs/update/BRIEF.md 4.5, 4.6).

     iOS       open the App Store page (itms-apps, then https).
     Android   androidFlow(level, what Play allows):
                 force      immediate -> (cancelled: stay on the force screen)
                            immediate failed -> flexible -> store
                 soft/nudge flexible -> store
                 Play unavailable (no Play, sideload, AppGallery, emulator,
                 module not built yet) -> the store link path.

   Pure over injected Play and opener, tested with fakes.
   ========================================================= */
import { androidFlow, type Level, type Platform, type StoreIds } from '@nibras/update-core'
import type { AndroidUpdate } from './androidUpdate'
import { openStore, type Opener, type OpenStoreResult } from './storeLink'

export type UpdateOutcome =
  | { readonly kind: 'play_started' }          // Play took over (flexible download started, or the full-screen update is running)
  | { readonly kind: 'play_cancelled' }        // the person said no in Play's own dialog: our screen stays as it was
  | { readonly kind: 'store'; readonly result: OpenStoreResult }

export interface UpdateDeps {
  readonly platform: Platform
  readonly ids: StoreIds
  readonly opener: Opener
  readonly android: Pick<AndroidUpdate, 'info' | 'startFlexible' | 'startImmediate'>
}

export async function performUpdate(level: Level, deps: UpdateDeps): Promise<UpdateOutcome> {
  const store = async (): Promise<UpdateOutcome> => ({ kind: 'store', result: await openStore(deps.platform, deps.ids, deps.opener) })
  if (deps.platform !== 'android') return store()
  const play = await deps.android.info()
  const flow = androidFlow(level, { immediateAllowed: play.immediateAllowed, flexibleAllowed: play.flexibleAllowed })
  if (flow === 'immediate') {
    const r = await deps.android.startImmediate()
    if (r === 'accepted') return { kind: 'play_started' }
    if (r === 'cancelled') return { kind: 'play_cancelled' }
    if (play.flexibleAllowed) {
      const f = await deps.android.startFlexible()
      if (f === 'accepted') return { kind: 'play_started' }
      if (f === 'cancelled') return { kind: 'play_cancelled' }
    }
    return store()
  }
  if (flow === 'flexible') {
    const r = await deps.android.startFlexible()
    if (r === 'accepted') return { kind: 'play_started' }
    if (r === 'cancelled') return { kind: 'play_cancelled' }
    return store()
  }
  return store()
}
