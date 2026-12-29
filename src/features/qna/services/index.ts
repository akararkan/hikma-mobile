/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import { qna } from './qna.js'
import type { Gateways } from '@/shared/api/registry'

export const httpGateways = {
  qna,
} satisfies Pick<Gateways, 'qna'>
