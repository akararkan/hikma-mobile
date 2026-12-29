/* =========================================================
   The policy client (docs/update/BRIEF.md 5.2 and 6.1).

   One question to our own server: GET /api/v1/app/version-policy?platform=ios|android.
   Public: no token, no cookies, and nothing about the person. Rules:

     · asked at most as often as shouldCheckPolicy says (1 h at launch,
       6 h on foreground, never limited for "Check for updates" and for a 426);
     · 5 second timeout; a failed or odd answer keeps the LAST GOOD policy;
     · the answer is hostile input: parsePolicy rebuilds it field by field;
     · ETag / 304 when the server offers it.

   The transport is injected: the app's fetch in lib/deviceStores.ts, a
   fake one in the tests (the tests never touch the network).
   ========================================================= */
import { parsePolicy, shouldCheckPolicy, type CheckTrigger, type Platform, type VersionPolicy } from '@nibras/update-core'
import type { PolicyStore } from './policyStore'

export const POLICY_PATH = '/api/v1/app/version-policy'
export const POLICY_TIMEOUT_MS = 5000
/** After a failed ask, an automatic check waits this long before asking again (a manual check or a 426 does not wait). */
export const FAILURE_BACKOFF_MS = 5 * 60_000
/** A policy is a few hundred bytes. Anything bigger is not one. */
export const POLICY_MAX_BYTES = 64 * 1024

export interface TransportResponse { readonly status: number; readonly etag: string | null; readonly text: string }
export interface PolicyTransport {
  /** GET the policy. Rejects on a network error or on timeout. */
  get(platform: Platform, opts: { etag: string | null; timeoutMs: number }): Promise<TransportResponse>
}

export type FetchOutcome =
  | { readonly kind: 'updated'; readonly policy: VersionPolicy }
  | { readonly kind: 'not_modified' }
  | { readonly kind: 'none' }          // 404: the server has no policy for this platform
  | { readonly kind: 'skipped' }       // asked too recently
  | { readonly kind: 'failed'; readonly why: 'network' | 'status' | 'too_big' | 'not_json' | string }

export function createPolicyClient(deps: { transport: PolicyTransport; store: PolicyStore; now: () => number }) {
  return {
    /** Ask the server if the rules allow it. Never throws. */
    async check(platform: Platform, trigger: CheckTrigger): Promise<FetchOutcome> {
      const now = deps.now()
      const cur = deps.store.get(platform)
      if (!shouldCheckPolicy(trigger, cur.lastCheckedAt, now)) return { kind: 'skipped' }
      const automatic = trigger === 'launch' || trigger === 'foreground'
      if (automatic && cur.lastFailedAt !== null && cur.lastFailedAt <= now && now - cur.lastFailedAt < FAILURE_BACKOFF_MS) return { kind: 'skipped' }
      let res: TransportResponse
      try {
        res = await deps.transport.get(platform, { etag: cur.policy ? cur.etag : null, timeoutMs: POLICY_TIMEOUT_MS })
      } catch {
        deps.store.markFailed(platform, deps.now())
        return { kind: 'failed', why: 'network' }
      }
      const at = deps.now()
      if (res.status === 304 && cur.policy) { deps.store.touch(platform, at); return { kind: 'not_modified' } }
      if (res.status === 404) { deps.store.touchNone(platform, at); return { kind: 'none' } }
      if (res.status !== 200) { deps.store.markFailed(platform, at); return { kind: 'failed', why: 'status' } }
      if (typeof res.text !== 'string' || res.text.length > POLICY_MAX_BYTES) { deps.store.markFailed(platform, at); return { kind: 'failed', why: 'too_big' } }
      let raw: unknown
      try { raw = JSON.parse(res.text) } catch { deps.store.markFailed(platform, at); return { kind: 'failed', why: 'not_json' } }
      const parsed = parsePolicy(raw, platform)
      if (!parsed.ok) { deps.store.markFailed(platform, at); return { kind: 'failed', why: parsed.code } }
      deps.store.saveGood(platform, raw, res.etag, at)
      return { kind: 'updated', policy: parsed.value }
    },
  }
}
export type PolicyClient = ReturnType<typeof createPolicyClient>

/**
 * Where the policy is asked for. Normally our own API; a development build may be pointed at a fake policy
 * (EXPO_PUBLIC_UPDATE_POLICY_URL, see docs/update/MOBILE.md). The override is INERT in a production build: `isDev` false
 * means it is never read, whatever the environment holds. Returns null for a base that is not an http(s) address.
 */
export function policyUrl(opts: { apiBase: string; platform: Platform; override?: string | null; isDev: boolean }): string | null {
  const own = typeof opts.apiBase === 'string' && /^https?:\/\//i.test(opts.apiBase) ? opts.apiBase.replace(/\/$/, '') + POLICY_PATH : null
  const ov = opts.isDev && typeof opts.override === 'string' ? opts.override.trim() : ''
  const base = ov && /^https?:\/\//i.test(ov) ? ov : own
  if (!base) return null
  if (/[?&]platform=/.test(base)) return base
  return `${base}${base.includes('?') ? '&' : '?'}platform=${encodeURIComponent(opts.platform)}`
}
