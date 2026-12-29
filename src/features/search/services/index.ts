/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { search } from './search.js'
import { searchEngine, tagEngine } from './engine.js'

export const httpGateways = {
  search,
  searchEngine,
  tagEngine,
} satisfies Pick<Gateways, 'search' | 'searchEngine' | 'tagEngine'>
