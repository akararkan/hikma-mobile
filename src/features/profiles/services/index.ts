/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { users, closeFriends } from './users.js'

export const httpGateways = {
  users,
  closeFriends,
} satisfies Pick<Gateways, 'users' | 'closeFriends'>
