/* The app's side of the URL guard (brief §3.11): the host lists, built once from configuration, and the three
   questions the transport asks about an outgoing URL.

     mayAttachAuth(url)     may this request carry our Authorization header?   (always enforced)
     checkOutgoingUrl(...)  does the URL break a transport rule?               (report | enforce | off)
     streamAuthHeaders()    the header an event stream authenticates with      (never the query string)

   No hostname is written here: the API host comes from EXPO_PUBLIC_API_BASE_URL, and any further first-party
   or storage host from the two optional lists in shared/platform/env.js. */
import { API_BASE, session } from '@/shared/api/config.js'
import { API_EXTRA_HOSTS, NET_URL_GUARD, SIGNED_URL_HOSTS } from '@/shared/platform/env.js'
import { guardOptionsFor, mayCarryAuth, routeTemplate, unsafeReason } from './core/index.ts'
import type { UnsafeReason, UrlGuardOptions } from './core/index.ts'
import { netLog } from './log.ts'
import { currentAppHeaders } from '@/shared/update/appHeaders.ts'

export const GUARD: UrlGuardOptions = guardOptionsFor({
  apiBase: API_BASE,
  /* Plain-http development hosts exist only in a development build. */
  allowDevHosts: typeof __DEV__ !== 'undefined' && __DEV__,
  extraApiHosts: API_EXTRA_HOSTS,
  signedUrlHosts: SIGNED_URL_HOSTS,
})

/**
 * Our Authorization header goes to our own API hosts and nowhere else. A caller that hands the transport an
 * absolute URL on another host (a caption file on a CDN, a promo video on object storage) gets the request
 * sent WITHOUT the header — the token is not that host's business.
 */
export function mayAttachAuth(url: string): boolean {
  return mayCarryAuth(url, GUARD)
}

export type GuardMode = 'off' | 'report' | 'enforce'
export const GUARD_MODE: GuardMode = NET_URL_GUARD === 'off' || NET_URL_GUARD === 'enforce' ? NET_URL_GUARD : 'report'

/**
 * Checks an outgoing URL against the transport rules.
 * `report` (default) writes one redacted line per rule and route and lets the request go; `enforce` returns
 * the reason so the transport refuses to send. The URL itself is never logged — only its route template.
 */
export function checkOutgoingUrl(url: string, method: string): UnsafeReason | null {
  if (GUARD_MODE === 'off') return null
  const reason = unsafeReason(url, GUARD)
  if (reason === null) return null
  const route = routeTemplate(url)
  netLog('warn', 'unsafe_url', { reason, method, route, mode: GUARD_MODE }, `${reason} ${method} ${route}`)
  return GUARD_MODE === 'enforce' ? reason : null
}

/**
 * What an event stream authenticates with: the Authorization header.
 * The access token must never ride the URL — a query string is written to access logs, proxy logs and crash
 * reports. Every stream endpoint reads the header first (the JWT filter runs before the controller).
 * @returns the headers to dial with, plus the token they carry so a self-heal can tell a stale dial apart.
 */
export function streamAuth(): { token: string; headers: Record<string, string> | undefined } {
  const token = session.getToken()
  /* The two update headers ride with the token (docs/update/BRIEF.md 5.6): a stream is an API request too. */
  return { token, headers: token ? { Authorization: `Bearer ${token}`, ...currentAppHeaders() } : undefined }
}
