/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { activity } from './activity.js'

export const httpGateways = {
  activity,
} satisfies Pick<Gateways, 'activity'>
