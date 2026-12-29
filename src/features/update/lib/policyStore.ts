/* =========================================================
   The last good policy and when it was last asked for, per platform
   (docs/update/BRIEF.md 5.2: "save the last good policy and
   lastCheckedAt per platform"). The decision runs on every launch and
   foreground from THIS copy, with no network.

   What is stored is the RAW policy JSON, parsed again (parsePolicy) on
   every read: storage is hostile input too.
   ========================================================= */
import { parsePolicy, type Platform, type VersionPolicy } from '@nibras/update-core'
import { UPDATE_KEY_PREFIX } from './installId'
import type { KeyValue } from './keyValue'

export interface StoredPolicy {
  readonly policy: VersionPolicy | null
  readonly etag: string | null
  /** The last successful ask (200, 304, or "no policy yet" 404). */
  readonly lastCheckedAt: number | null
  /** The last ask that failed (timeout, offline, bad answer): a short back-off, so a dead network is not retried on every foreground. */
  readonly lastFailedAt: number | null
}

export const policyKey = (platform: Platform): string => `${UPDATE_KEY_PREFIX}policy.${platform}.v1`
const ETAG_RE = /^(W\/)?"[\x21\x23-\x7E]{1,120}"$/

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

export function createPolicyStore(kv: KeyValue) {
  const read = (platform: Platform): StoredPolicy => {
    const empty: StoredPolicy = { policy: null, etag: null, lastCheckedAt: null, lastFailedAt: null }
    let text: string | null = null
    try { text = kv.get(policyKey(platform)) } catch { return empty }
    if (!text) return empty
    try {
      const o = JSON.parse(text) as Record<string, unknown>
      const parsed = parsePolicy(o.policy, platform)
      return {
        policy: parsed.ok ? parsed.value : null,
        etag: typeof o.etag === 'string' && ETAG_RE.test(o.etag) && parsed.ok ? o.etag : null,
        lastCheckedAt: numOrNull(o.lastCheckedAt),
        lastFailedAt: numOrNull(o.lastFailedAt),
      }
    } catch { return empty }
  }
  const write = (platform: Platform, raw: unknown, v: StoredPolicy): void => {
    try { kv.set(policyKey(platform), JSON.stringify({ policy: raw, etag: v.etag, lastCheckedAt: v.lastCheckedAt, lastFailedAt: v.lastFailedAt })) } catch { /* not persisted this time */ }
  }
  return {
    get: read,
    /** A new good policy (the raw JSON that parsePolicy accepted). */
    saveGood(platform: Platform, raw: unknown, etag: string | null, now: number): void {
      write(platform, raw, { policy: null, etag: etag && ETAG_RE.test(etag) ? etag : null, lastCheckedAt: now, lastFailedAt: null })
    },
    /** 304: the saved policy is still current. */
    touch(platform: Platform, now: number): void {
      const cur = read(platform)
      write(platform, cur.policy, { ...cur, lastCheckedAt: now, lastFailedAt: null })
    },
    /** The server has no policy for this platform (404): keep what we have, remember that we asked. */
    touchNone(platform: Platform, now: number): void {
      const cur = read(platform)
      write(platform, cur.policy, { ...cur, lastCheckedAt: now, lastFailedAt: null })
    },
    /** The ask failed: keep the last good policy and back off for a few minutes. */
    markFailed(platform: Platform, now: number): void {
      const cur = read(platform)
      write(platform, cur.policy, { ...cur, lastFailedAt: now })
    },
  }
}
export type PolicyStore = ReturnType<typeof createPolicyStore>
