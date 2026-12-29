/* =========================================================
   Server codes for steps 7 to 11 -> one friendly sentence.

   Same promise as lib/errors.ts: a person never sees a code. Every
   errorCode the server can answer on /interests, /me/interests,
   /me/onboarding and /me/contacts (docs/signup/API.md and the
   controllers) maps to a key in lib/onboardingStrings.ts, and
   lib/__tests__/onboarding.test.mjs proves none is missing.

   Pure. Nothing here ever receives a phone number or a contact.
   ========================================================= */
import type { SignupFailure } from './errors.ts'
import { hasOnbKey, type OnbKey } from './onboardingStrings.ts'

/** Every errorCode these calls can answer. A new one added to API.md belongs here and in the strings. */
export const ONBOARDING_ERROR_CODES = ['INTERESTS_INVALID', 'ONBOARDING_STEP_INVALID', 'CONTACTS_MINOR', 'CONTACTS_INVALID', 'CONTACTS_BUDGET', 'CONTACTS_FLAGGED'] as const
/** The `details.code` values of INTERESTS_INVALID (signup-core's validateInterests). */
export const INTEREST_ERROR_SUBCODES = ['unknown_topic', 'conflict', 'too_few', 'too_many', 'too_many_less'] as const

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** One failed call -> one sentence key. Total: always answers, never throws, never echoes the server's own text. */
export function describeOnboardingFailure(f: SignupFailure): OnbKey {
  if (f.kind === 'offline') return 'onb.err.offline'
  switch (f.code) {
    case 'INTERESTS_INVALID': {
      const key = `onb.err.interests.${str(f.details?.code)}`
      return hasOnbKey(key) ? key : 'onb.err.interests.generic'
    }
    case 'ONBOARDING_STEP_INVALID': return 'onb.err.step'
    case 'CONTACTS_MINOR': return 'onb.err.contacts.minor'
    case 'CONTACTS_INVALID': return 'onb.err.contacts.invalid'
    case 'CONTACTS_BUDGET': return 'onb.err.contacts.budget'
    case 'CONTACTS_FLAGGED': return 'onb.err.contacts.flagged'
    default:
      if (f.status === 401) return 'onb.err.signedOut'
      if (f.status === 429) return 'onb.err.tooMany'
      return 'onb.err.generic'
  }
}

/** True for the answer that means "this account can't use contact features" (a minor): the step is skipped silently. */
export const isMinorRefusal = (f: SignupFailure): boolean => f.kind === 'api' && f.code === 'CONTACTS_MINOR'
