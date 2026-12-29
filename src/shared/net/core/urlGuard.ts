/* The URL guard (brief §3.11): runs on every outgoing request, stream and upload before anything is sent.

   Rules: only https / wss (plus NAMED development hosts over plain http, a list that is empty in a store
   build); no user info in the URL; the host must be one we know; no credential-like name in the query string
   or the fragment (except on the signed-URL storage hosts, where the signature is the point); and the
   Authorization header goes only to our own API hosts.

   An UnsafeUrlError never contains the URL: the URL may hold the very secret we are refusing to send. */
import { isSensitiveKey } from './redact.ts'

export type UnsafeReason = 'parse' | 'scheme' | 'userinfo' | 'host_not_allowed' | 'credential_in_query' | 'credential_in_fragment'

export class UnsafeUrlError extends Error {
  readonly reason: UnsafeReason
  constructor(reason: UnsafeReason) {
    super(`unsafe_url ${reason}`)
    this.name = 'UnsafeUrlError'
    this.reason = reason
  }
}

export interface UrlGuardOptions {
  /** Hosts of our own API and realtime gateway. Only these ever receive our Authorization header. */
  apiHosts: string[]
  /** Storage hosts that receive presigned upload or download URLs. They carry a signature in the query by design. */
  signedUrlHosts: string[]
  /** Development only: hosts allowed over plain http or ws (for example localhost). Must be empty in store builds. */
  devHosts: string[]
}

const hostOf = (u: URL): string => u.hostname.toLowerCase().replace(/^\[|\]$/g, '')

/** Throws UnsafeUrlError, or returns the parsed URL. */
export function assertSafeRequestUrl(raw: string, o: UrlGuardOptions): URL {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new UnsafeUrlError('parse')
  }
  const host = hostOf(u)
  const secureScheme = u.protocol === 'https:' || u.protocol === 'wss:'
  const plainScheme = u.protocol === 'http:' || u.protocol === 'ws:'
  if (!secureScheme && !(plainScheme && o.devHosts.includes(host))) throw new UnsafeUrlError('scheme')
  if (u.username !== '' || u.password !== '') throw new UnsafeUrlError('userinfo')

  const isApi = o.apiHosts.includes(host)
  const isSigned = o.signedUrlHosts.includes(host)
  if (!isApi && !isSigned && !o.devHosts.includes(host)) throw new UnsafeUrlError('host_not_allowed')

  if (!isSigned) {
    for (const key of u.searchParams.keys()) if (isSensitiveKey(key)) throw new UnsafeUrlError('credential_in_query')
    if (u.hash.length > 1) {
      for (const key of new URLSearchParams(u.hash.slice(1)).keys()) if (isSensitiveKey(key)) throw new UnsafeUrlError('credential_in_fragment')
    }
  }
  return u
}

/** Same check, as a value: null when the URL is safe, the reason when it is not. For report-only mode. */
export function unsafeReason(raw: string, o: UrlGuardOptions): UnsafeReason | null {
  try {
    assertSafeRequestUrl(raw, o)
    return null
  } catch (e) {
    return e instanceof UnsafeUrlError ? e.reason : 'parse'
  }
}

/** The Authorization header goes only to our own API hosts. Never to storage, CDN, link previews or redirects elsewhere. */
export function shouldAttachAuth(url: URL, o: Pick<UrlGuardOptions, 'apiHosts' | 'devHosts'>): boolean {
  const host = hostOf(url)
  return o.apiHosts.includes(host) || o.devHosts.includes(host)
}

/** String form of shouldAttachAuth, for call sites that hold a raw URL. An unparsable URL never gets the header. */
export function mayCarryAuth(raw: string, o: Pick<UrlGuardOptions, 'apiHosts' | 'devHosts'>): boolean {
  try {
    const u = new URL(raw)
    if (u.username !== '' || u.password !== '') return false
    return shouldAttachAuth(u, o)
  } catch {
    return false
  }
}

/** After a redirect, the final host must still be allowed. Call with response.url when the client follows redirects. */
export function assertRedirectTargetSafe(finalUrl: string, o: UrlGuardOptions): void {
  assertSafeRequestUrl(finalUrl, o)
}

export const LOCAL_DEV_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '10.0.2.2', '::1']

export interface GuardSetup {
  /** The configured API origin, e.g. "https://api.example.org". */
  apiBase: string
  /** True only in a development build. A store build passes false, which leaves devHosts empty. */
  allowDevHosts: boolean
  /** Extra API hosts (a separate realtime gateway). */
  extraApiHosts?: string[]
  signedUrlHosts?: string[]
}

/**
 * Builds the guard's host lists from the configured API origin, so no hostname is written in code.
 * A plain-http API base is honoured ONLY in a development build, and only by naming its host as a dev host;
 * a store build with an http base ends up with an API host that can only be reached over https — i.e. it
 * refuses to send, which is the intended failure.
 */
export function guardOptionsFor(s: GuardSetup): UrlGuardOptions {
  const apiHosts = new Set<string>()
  const devHosts = new Set<string>()
  let baseIsPlain = false
  try {
    const u = new URL(s.apiBase)
    apiHosts.add(hostOf(u))
    baseIsPlain = u.protocol === 'http:'
  } catch { /* no usable base: nothing is an API host, so nothing gets our Authorization header */ }
  for (const h of s.extraApiHosts ?? []) if (h) apiHosts.add(h.toLowerCase())
  if (s.allowDevHosts) {
    for (const h of LOCAL_DEV_HOSTS) devHosts.add(h)
    if (baseIsPlain) for (const h of apiHosts) devHosts.add(h) // a LAN address in a developer's .env
  }
  return {
    apiHosts: [...apiHosts],
    signedUrlHosts: (s.signedUrlHosts ?? []).filter(Boolean).map((h) => h.toLowerCase()),
    devHosts: [...devHosts],
  }
}
