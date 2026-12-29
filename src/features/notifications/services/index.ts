/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { mentions } from './mentions.js'
import { notifications } from './notifications.js'

export const httpGateways = {
  mentions,
  notifications,
} satisfies Pick<Gateways, 'notifications' | 'mentions'>
