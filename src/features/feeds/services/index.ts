/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition.
   `satisfies` makes the compiler check the JS driver against the contract. */
import type { Gateways } from '@/shared/api/registry'
import { feed } from './feed.js'

export const httpGateways = {
  feed,
} satisfies Pick<Gateways, 'feed'>
