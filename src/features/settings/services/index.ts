/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { settings } from './settings.js'
import { security } from './security.js'

export const httpGateways = {
  settings,
  security,
} satisfies Pick<Gateways, 'settings' | 'security'>
