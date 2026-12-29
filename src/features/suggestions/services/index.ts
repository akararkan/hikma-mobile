/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { suggestions } from './suggestions.js'

export const httpGateways = {
  suggestions,
} satisfies Pick<Gateways, 'suggestions'>
