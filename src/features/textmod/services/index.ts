/* HTTP driver for this feature's gateway: the real implementation behind ../types. Registered by src/composition. */
import { textmod } from './textmod.js'
import type { Gateways } from '@/shared/api/registry'

export const httpGateways = {
  textmod,
} satisfies Pick<Gateways, 'textmod'>
