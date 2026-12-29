/* Create account (all 11 steps): public surface. Screens are reached through the router (src/app/(auth)/sign-up). */
export { AFTER_SECURE_ROUTE, goAfterSecure } from './lib/afterSecure'
export { IDENTITY_STEPS, ROUTES as SIGNUP_ROUTES, TOTAL_STEPS as SIGNUP_TOTAL_STEPS, positionOf as signupPosition } from './lib/flow'
/* Steps 7 to 11 and Settings. */
export { ONBOARDING_ROUTES, PERSONALIZE_STEPS, resumeRoute } from './lib/onboardingFlow'
export { useOnboardingResume } from './hooks/useOnboardingResume'
export { InterestsEditor } from './components/InterestsEditor'
export { DiscoverableChoice } from './components/DiscoverableChoice'
export { ContactsExplainer, ContactsProgress, ContactsResults } from './components/ContactsPanel'
export { useContactsFinder } from './hooks/useContactsFinder'
export { meApi } from './api/meClient'
export { useOnboardingText } from './lib/useOnboardingText'
export { describeOnboardingFailure } from './lib/onboardingErrors'
export { NO_PICKS, sanitizePicks, saveKind, samePicks, visibleTopics, type Picks } from './lib/interestsLogic'
