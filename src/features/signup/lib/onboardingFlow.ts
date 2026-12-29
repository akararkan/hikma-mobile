/* =========================================================
   Steps 7 to 11: where each one lives, what follows it, and what
   the app does with the server's "next step" at launch.

   Pure. The order comes from signup-core's STEPS (the server uses
   the same table). The server stores the NEXT step to show
   (`interests|avatar|contacts|follow|notifications`, then `done`);
   a step that is not one of those (null, `done`, anything new) means
   "nothing to resume": the person goes home. Nobody is ever sent
   into setup they have finished, or trapped in it.
   ========================================================= */
import { STEPS, type StepId } from '@nibras/signup-core'

export type PersonalizeStep = Extract<StepId, 'interests' | 'avatar' | 'contacts' | 'follow' | 'notifications'>
export const PERSONALIZE_STEPS: readonly PersonalizeStep[] = ['interests', 'avatar', 'contacts', 'follow', 'notifications']

export const ONBOARDING_ROUTES = {
  interests: '/(auth)/sign-up/interests',
  avatar: '/(auth)/sign-up/avatar',
  contacts: '/(auth)/sign-up/contacts',
  follow: '/(auth)/sign-up/follow',
  notifications: '/(auth)/sign-up/notifications',
} as const
export type OnboardingRoute = (typeof ONBOARDING_ROUTES)[PersonalizeStep]

export const HOME_ROUTE = '/(app)/(tabs)' as const

export const isPersonalizeStep = (s: unknown): s is PersonalizeStep => typeof s === 'string' && (PERSONALIZE_STEPS as readonly string[]).includes(s)

/** The step after `step`, or 'done' after the last one. */
export function stepAfter(step: PersonalizeStep): PersonalizeStep | 'done' {
  return PERSONALIZE_STEPS[PERSONALIZE_STEPS.indexOf(step) + 1] ?? 'done'
}
/** The step before `step` (Back inside steps 7 to 11), or null on the first. */
export function stepBefore(step: PersonalizeStep): PersonalizeStep | null {
  return PERSONALIZE_STEPS[PERSONALIZE_STEPS.indexOf(step) - 1] ?? null
}
/** Where `stepAfter` leads: the next screen, or Home. */
export const routeAfter = (step: PersonalizeStep): OnboardingRoute | typeof HOME_ROUTE => {
  const next = stepAfter(step)
  return next === 'done' ? HOME_ROUTE : ONBOARDING_ROUTES[next]
}

/** "Step 7 of 11". */
export function positionOfStep(step: PersonalizeStep): { n: number; total: number } {
  return { n: STEPS.findIndex(s => s.id === step) + 1, total: STEPS.length }
}

/** The step a pathname draws (expo-router's pathname, groups removed), or null for anything else. */
export function stepOfPathname(pathname: string): PersonalizeStep | null {
  const last = pathname.replace(/\/+$/, '').split('/').pop() ?? ''
  return pathname.includes('/sign-up/') && isPersonalizeStep(last) ? last : null
}

/** The server's answer to "where was I?" at launch -> the route to open, or null = go home as usual. */
export function resumeRoute(step: unknown): OnboardingRoute | null {
  return isPersonalizeStep(step) ? ONBOARDING_ROUTES[step] : null
}

/** After step 6 the server says `nextStep`; anything that is not a known step starts at the first. */
export function routeAfterSecure(nextStep: string | null | undefined): OnboardingRoute {
  return ONBOARDING_ROUTES[isPersonalizeStep(nextStep) ? nextStep : 'interests']
}
