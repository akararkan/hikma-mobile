/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { auth } from './auth.js'

export const httpGateways = {
  auth,
} satisfies Pick<Gateways, 'auth'>
