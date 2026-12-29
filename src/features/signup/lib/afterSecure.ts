/* =========================================================
   THE HAND-OFF: what happens when step 6 ("secure") succeeds.

   >>> This is the ONE place that decides where a new account goes
   >>> next: step 7 (interests), then photo, contacts, follow and
   >>> notifications (src/app/(auth)/sign-up/*, the screens in
   >>> features/signup/screens). Each step saves where the person is
   >>> with PUT /me/onboarding, so a restart resumes (the boot gate
   >>> asks GET /me/onboarding, hooks/useOnboardingResume.ts).

   `nextStep` is the server's answer (API.md: 'interests'); a value
   that is not one of the five steps starts at the first.
   ========================================================= */
import { ONBOARDING_ROUTES, routeAfterSecure, type OnboardingRoute } from './onboardingFlow.ts'

/** Where a brand-new account goes: step 7, the interests picker. */
export const AFTER_SECURE_ROUTE = ONBOARDING_ROUTES.interests

/** Only what the hand-off needs from the router (kept structural so this file stays free of the router import). */
export interface Replacer { replace(href: OnboardingRoute): void }

export function goAfterSecure(router: Replacer, nextStep: string): void {
  router.replace(routeAfterSecure(nextStep))
}
