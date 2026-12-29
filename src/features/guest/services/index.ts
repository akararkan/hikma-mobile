/* HTTP driver for this feature's gateway: the real implementation behind the contract in ../types.
   Registered by src/composition. `satisfies` makes the compiler check the JS driver against the contract. */
import type { Gateways } from '@/shared/api/registry'
import { guest } from './guestApi.js'

export const httpGateways = {
  guest,
} satisfies Pick<Gateways, 'guest'>
