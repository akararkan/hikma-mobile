/* =========================================================
   Where a SIGNED-IN person lands on launch: the tab they were on
   last time (docs/guest/BRIEF.md 4.1), else Home. A link or a
   notification tap that names a screen goes there instead (that
   path never reaches this). Guests always land on Reels.
   ========================================================= */
import { resolveLanding } from '@nibras/guest-core'
import { readLastTab } from '@/shared/navigation/lastTab'
import { appHrefOfCore } from './routeMap'

export function landingHref(): string {
  try {
    return appHrefOfCore(resolveLanding({ session: { signedIn: true }, lastTab: readLastTab() })) ?? '/(app)/(tabs)'
  } catch {
    return '/(app)/(tabs)'
  }
}
