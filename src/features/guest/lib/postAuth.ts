/* =========================================================
   Where a person goes when sign-up or log-in is done
   (docs/guest/BRIEF.md 4.6 step 4: "the screen they were on, not
   a generic home").

   `resolvePostAuthRoute()` answers with the in-app route of the
   stored intent (parsed again as hostile input) or, with none, the
   normal home. It never performs anything: `useGuestReplay` does
   that, and only once the person is OUT of sign-up and onboarding
   (`inSetupFlow`), so a like never fires mid-onboarding.
   ========================================================= */
import { planFor, inSetupFlow } from './replay'
import { intentStore } from './deviceStores'

export const DEFAULT_AFTER_AUTH = '/(app)/(tabs)'

export function resolvePostAuthRoute(fallback: string = DEFAULT_AFTER_AUTH): string {
  try {
    const pending = intentStore.read()
    return (pending ? planFor(pending).href : null) ?? fallback
  } catch {
    return fallback
  }
}

export { inSetupFlow }

/** The end of setup: Home underneath (so Back has somewhere to go), then the screen the guest was on, if there was one. */
export function goAfterSetup(router: { replace(href: any): void; push(href: any): void }): void {
  const to = resolvePostAuthRoute()
  router.replace(DEFAULT_AFTER_AUTH)
  if (to !== DEFAULT_AFTER_AUTH) router.push(to)
}
