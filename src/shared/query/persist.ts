/* =========================================================
   Query persistence — the "local cache" driver for server
   state. Selected queries are written to the LocalCache (MMKV)
   so the app paints last-known data instantly on a cold start
   and while offline, then revalidates in the background.

   Only ROOTS named in `persistRoots` are stored (the first
   element of the query key), so nothing sensitive is persisted
   by accident. Entries expire after `maxAgeMs`, and the cache is
   wiped on sign-out so one account's data never greets the next.
   ========================================================= */
import { dehydrate, hydrate, type QueryClient } from '@tanstack/react-query'
import { localCache } from '@/shared/storage'
import { on, off, SIGNED_OUT } from '@/shared/platform/appEvents.js'
import { unwrap, wrap } from './persistEnvelope'

const KEY = 'query-state'
const DEFAULT_MAX_AGE = 24 * 60 * 60 * 1000

export function persistQueries(
  client: QueryClient,
  { persistRoots, buster, maxAgeMs = DEFAULT_MAX_AGE, throttleMs = 1500 }:
    { persistRoots: readonly string[]; buster: string; maxAgeMs?: number; throttleMs?: number },
): () => void {
  /* Only a blob written by THIS app version/schema is hydrated; an older one (or one written
     before the envelope existed) is dropped — see ./persistEnvelope.ts. */
  const saved = unwrap<ReturnType<typeof dehydrate>>(localCache.get<unknown>(KEY), buster)
  if (saved) hydrate(client, saved)
  else localCache.remove(KEY)

  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    timer = null
    localCache.set(KEY, wrap(dehydrate(client, {
      shouldDehydrateQuery: q =>
        q.state.status === 'success' && persistRoots.includes(String(q.queryKey[0])),
    }), buster), maxAgeMs)
  }
  const unsub = client.getQueryCache().subscribe(() => {
    if (!timer) timer = setTimeout(flush, throttleMs)
  })

  const onSignOut = () => { localCache.clear(); client.clear() }
  on(SIGNED_OUT, onSignOut)

  return () => {
    unsub()
    off(SIGNED_OUT, onSignOut)
    if (timer) clearTimeout(timer)
  }
}
