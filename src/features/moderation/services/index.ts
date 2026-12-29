/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import { admin } from './admin.js'
import { moderation } from './moderation.js'
import type { Gateways } from '@/shared/api/registry'

export const httpGateways = {
  admin,
  moderation,
} satisfies Pick<Gateways, 'admin' | 'moderation'>
