/* The in-memory "already nudged" set for this app run. Cleared on sign-out (nothing survives to the next account),
   never stored, never logged. */
import { on, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents.js'
import { createNudgedSet } from './nudged'

export const nudgedSession = createNudgedSet()
on(PRIVATE_DATA_CLEARED, () => { nudgedSession.clear() })
