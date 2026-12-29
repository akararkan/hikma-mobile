/* =========================================================
   Boot: "was this person in the middle of setup?"

   The boot gate calls this once the session is known to be good.
   It asks GET /me/onboarding ONCE per launch:

     a step           -> the route of that step (the gate opens it)
     null / done      -> nothing (an account made before these steps
                         existed is never prompted)
     no answer in 2.5 s, offline, any error -> nothing: Home.

   Never a trap: a slow or failing server only ever means "go home".

   The same answer says whether to show the one-time guest-mode card
   (guestNotice.needed): it is handed to features/guest/lib/guestNotice.ts,
   so there is no second request.
   ========================================================= */
import React from 'react'
import { meApi } from '../api/meClient'
import { resumeRoute, type OnboardingRoute } from '../lib/onboardingFlow'
import { feedNotice } from '@/features/guest/lib/guestNotice'

export const RESUME_DEADLINE_MS = 2500

/** One launch, one answer: the gate may remount, the question is not asked twice. */
let answer: { route: OnboardingRoute | null } | null = null

export function useOnboardingResume(enabled: boolean): { settled: boolean; route: OnboardingRoute | null } {
  const [state, setState] = React.useState<{ route: OnboardingRoute | null } | null>(answer)
  React.useEffect(() => {
    if (!enabled || answer) return
    let alive = true
    const finish = (route: OnboardingRoute | null) => {
      if (answer) return
      answer = { route }
      if (alive) setState(answer)
    }
    const timer = setTimeout(() => finish(null), RESUME_DEADLINE_MS)
    void meApi.getOnboarding().then(r => {
      /* The same answer carries the one-time guest-mode card (BRIEF 5.2). Handed on even when it arrives after the deadline; a failed call hands on nothing. */
      if (r.ok) feedNotice(r.value.guestNeeded, r.value.step)
      finish(r.ok ? resumeRoute(r.value.step) : null)
    })
    return () => { alive = false; clearTimeout(timer) }
  }, [enabled])
  return { settled: !enabled || state !== null, route: state?.route ?? null }
}
