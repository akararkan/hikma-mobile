/* Moving through steps 7 to 11: save where the person is, then go there. Saving is best effort: setup never waits on it and never fails because of it. */
import React from 'react'
import { useRouter, type Href } from 'expo-router'
import { meApi } from '../api/meClient'
import { goAfterSetup } from '@/features/guest/lib/postAuth'
import { ONBOARDING_ROUTES, routeAfter, stepAfter, type PersonalizeStep } from '../lib/onboardingFlow'

export function useOnboardingAdvance(step: PersonalizeStep) {
  const router = useRouter()
  /** The step is finished or skipped: remember the next one on the server, then show it (or Home after the last). */
  const next = React.useCallback(() => {
    const after = stepAfter(step)
    void meApi.setOnboarding(after)                 // a failure changes nothing for the person; the next launch just resumes one step earlier
    if (after === 'done') goAfterSetup(router)         // Home, or the screen a guest was on before they signed up
    else router.replace(ONBOARDING_ROUTES[after] as Href)
  }, [router, step])
  /** "Skip the rest of setup": done, straight to Home. */
  const skipAll = React.useCallback(() => {
    void meApi.setOnboarding('done')
    goAfterSetup(router)
  }, [router])
  return { next, skipAll, nextRoute: routeAfter(step) }
}
