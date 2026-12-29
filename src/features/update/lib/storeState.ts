/* =========================================================
   Store state: is the new version really there for THIS person?
   (docs/update/BRIEF.md 5.4)

     iOS      Apple's public lookup for the bundle id and region only:
                store version >= target  -> confirmed
                store version <  target  -> missing (Apple's page is behind)
                the lookup failed / timed out (3 s) / said nothing -> unknown
              Cached 6 hours, so the lookup is made a few times a day.
     Android  from the Google Play answer (lib/androidUpdate.ts):
                Play offers an update   -> confirmed
                Play offers none        -> missing (a staged rollout has not reached this device)
                Play unavailable/error  -> unknown (no Play services, sideload, AppGallery, emulator)

   Pure over injected fetch / storage / clock.
   ========================================================= */
import { compareVersions, parseVersion, type StoreState } from '@nibras/update-core'
import { UPDATE_KEY_PREFIX } from './installId'
import type { KeyValue } from './keyValue'

export const LOOKUP_TIMEOUT_MS = 3000
export const LOOKUP_CACHE_MS = 6 * 3_600_000
/** A failed lookup is not retried for this long (a quiet 'unknown' costs nothing; three seconds of waiting every launch does). */
export const LOOKUP_FAIL_CACHE_MS = 10 * 60_000

const BUNDLE_ID_RE = /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/
const REGION_RE = /^[A-Za-z]{2}$/

/** The lookup address. Only the bundle id and the two-letter region go in; anything else is refused. */
export function lookupUrl(bundleId: string, region: string | null | undefined): string | null {
  if (typeof bundleId !== 'string' || bundleId.length > 155 || !BUNDLE_ID_RE.test(bundleId)) return null
  const r = typeof region === 'string' && REGION_RE.test(region) ? region.toLowerCase() : 'us'
  return `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(bundleId)}&country=${r}`
}

/** The store version in Apple's answer, or null for an answer that does not carry a clean one. */
export function parseLookup(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 2_000_000) return null
  let o: unknown
  try { o = JSON.parse(text) } catch { return null }
  if (typeof o !== 'object' || o === null) return null
  const results = (o as { results?: unknown }).results
  if (!Array.isArray(results) || results.length === 0) return null
  const first = results[0] as { version?: unknown }
  return typeof first?.version === 'string' && parseVersion(first.version) ? first.version : null
}

/** iOS: the store's version against the target. */
export function iosStoreState(storeVersion: string | null, target: string): StoreState {
  const s = parseVersion(storeVersion), t = parseVersion(target)
  if (!s || !t) return 'unknown'
  return compareVersions(s, t) >= 0 ? 'confirmed' : 'missing'
}

export type PlayStatus = 'available' | 'none' | 'unavailable'
/** Android: Google Play's answer. */
export function androidStoreState(play: PlayStatus): StoreState {
  return play === 'available' ? 'confirmed' : play === 'none' ? 'missing' : 'unknown'
}

export interface LookupDeps {
  readonly kv: KeyValue
  readonly now: () => number
  /** GET `url` and return the body text. Rejects on a network error or a non-200 answer. Must honour the timeout. */
  readonly get: (url: string, timeoutMs: number) => Promise<string>
  readonly bundleId: string
  readonly region: string | null
}

export const LOOKUP_KEY = `${UPDATE_KEY_PREFIX}iosLookup.v1`

/** The App Store's current version for this app: cached 6 hours, asked with a 3 second timeout. null = unknown. */
export function createIosLookup(deps: LookupDeps) {
  async function storeVersion(): Promise<string | null> {
    const now = deps.now()
    try {
      const cached = deps.kv.get(LOOKUP_KEY)
      if (cached) {
        const c = JSON.parse(cached) as { at?: unknown; version?: unknown }
        if (typeof c.at === 'number' && c.at <= now) {
          const age = now - c.at
          if (c.version === null && age < LOOKUP_FAIL_CACHE_MS) return null
          if (typeof c.version === 'string' && parseVersion(c.version) && age < LOOKUP_CACHE_MS) return c.version
        }
      }
    } catch { /* a damaged cache is a cache miss */ }
    const url = lookupUrl(deps.bundleId, deps.region)
    if (!url) return null
    let version: string | null = null
    try { version = parseLookup(await deps.get(url, LOOKUP_TIMEOUT_MS)) } catch { version = null }
    try { deps.kv.set(LOOKUP_KEY, JSON.stringify({ at: deps.now(), version })) } catch { /* not cached */ }
    return version
  }
  return {
    storeVersion,
    async state(target: string): Promise<StoreState> { return iosStoreState(await storeVersion(), target) },
  }
}
