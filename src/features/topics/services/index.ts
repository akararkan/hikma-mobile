/* HTTP driver for this feature's gateway — the real implementation behind
   the contract declared in ../types. Registered by src/composition. */
import { tags } from './tags.js'
import type { Gateways } from '@/shared/api/registry'

export const httpGateways = {
  tags,
} satisfies Pick<Gateways, 'tags'>
