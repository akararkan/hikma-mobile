/* Cache-version guard for query persistence (perf spec §20.18: "persisted cache from an older app
   version — use a version key and drop it"). Pure, so it is unit-tested without React Native.

   The persisted blob is wrapped as { b: <buster>, s: <dehydrated state> }. On read, anything that is
   not an envelope with the SAME buster — including a blob written before this guard existed — is
   dropped instead of hydrated. A new app version or a bumped QUERY_CACHE_SCHEMA therefore starts
   clean; the only cost is one cold read of the few persisted roots (settings). */

/** Bump when the SHAPE of a persisted query changes without an app-version change. */
export const QUERY_CACHE_SCHEMA = 2   // 2026-12-26: the topic / madhhab vocabularies are no longer persisted

export type Envelope<T> = { b: string; s: T }

export function makeBuster(appVersion: string, build: string): string {
  return `${appVersion || '0'}:${build || '0'}:s${QUERY_CACHE_SCHEMA}`
}

export function wrap<T>(state: T, buster: string): Envelope<T> {
  return { b: buster, s: state }
}

/** The state to hydrate, or null when it must be dropped. */
export function unwrap<T>(saved: unknown, buster: string): T | null {
  if (!saved || typeof saved !== 'object') return null
  const e = saved as Partial<Envelope<T>>
  if (typeof e.b !== 'string' || e.b !== buster || e.s == null) return null
  return e.s
}
