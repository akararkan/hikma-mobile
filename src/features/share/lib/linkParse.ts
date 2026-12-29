/* =========================================================
   Incoming links (brief §12.1–§12.2) — pure.

   Shapes the app opens:
     https://<web-domain>/p/{token}   post
     https://<web-domain>/r/{token}   reel    (the backend contract §5.4. This app ALSO uses /r/{token} for research short
                                              links: the /r screen asks the server first and falls back to research — LinkResolveScreen)
     https://<web-domain>/u/{handle}  profile
     ikamobileapp://p/{token} …       the app's own scheme (the web page's "Open in app" fallback)

   Only those three PATHS open the app (§12.3 Paths); every other web
   page stays in the browser. The domain list is configuration
   (`nibras.example` is the placeholder, §12.1). Tokens are opaque and
   short (8–10 base62) — but the grammar also accepts a UUID, because
   older servers mint the post id as the token (shareLinks.ts).

   Links carry NO user id; an optional opaque `ref` query is kept only so
   the server can map attribution — never interpreted here.
   ========================================================= */

/* The guest-mode links (/reels/{id}, /tags/{tag}, /shop, /store/{id}, /about, /terms, /privacy, /help) are checked by the same
   route table the gate uses (packages/guest-core). A RELATIVE import on purpose: this file is run by `test:share` with no
   path-alias hook. */
import { parseRoute } from '../../../../packages/guest-core/src/guest.ts'

export type LinkKind = 'post' | 'reel' | 'profile'

export interface ParsedLink {
  kind: LinkKind
  /** Opaque token (post/reel) or username (profile). */
  value: string
  /** Opaque attribution ref, if present. */
  ref: string | null
  /** The in-app route that resolves it (the screen asks the server — GET /links/{token} — before showing anything). */
  href: { pathname: '/p/[token]' | '/r/[token]' | '/u/[handle]'; params: Record<string, string> }
}

export const DEFAULT_LINK_HOSTS: readonly string[] = ['nibras.example']
const APP_SCHEME = 'ikamobileapp:'

const TOKEN = /^(?:[0-9A-Za-z]{6,32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const HANDLE = /^[A-Za-z0-9_.]{2,30}$/

function split(url: string): { host: string; scheme: string; path: string[]; query: URLSearchParams } | null {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i.exec(url.trim())
  if (!m) return null
  const scheme = m[1].toLowerCase() + ':'
  let host = m[2].toLowerCase()
  let rest = m[3]
  // The app scheme has no host: ikamobileapp://p/abc → host "p", path "/abc". Fold the first segment back into the path.
  if (scheme === APP_SCHEME) { rest = `/${host}${rest}`; host = '' }
  const at = host.lastIndexOf('@'); if (at >= 0) return null                       // userinfo tricks (https://nibras.example@evil.test)
  host = host.replace(/:\d+$/, '')
  return { host, scheme, path: rest.split('/').filter(Boolean), query: new URLSearchParams(m[4] || '') }
}

export function parseIncomingLink(url: unknown, hosts: readonly string[] = DEFAULT_LINK_HOSTS): ParsedLink | null {
  if (typeof url !== 'string' || url.length > 2048) return null
  const u = split(url)
  if (!u) return null
  const web = u.scheme === 'https:' && hosts.some(h => u.host === h.toLowerCase())
  if (!web && u.scheme !== APP_SCHEME) return null                                  // http:, javascript:, other hosts → never ours
  if (u.path.length !== 2) return null                                              // two segments only
  const [seg, rawValue] = u.path
  let value: string
  try { value = decodeURIComponent(rawValue) } catch { return null }
  const ref = u.query.get('ref')
  const refOk = ref && /^[A-Za-z0-9_-]{1,64}$/.test(ref) ? ref : null
  if (seg === 'p' && TOKEN.test(value)) return { kind: 'post', value, ref: refOk, href: { pathname: '/p/[token]', params: { token: value } } }
  if (seg === 'r' && TOKEN.test(value)) return { kind: 'reel', value, ref: refOk, href: { pathname: '/r/[token]', params: { token: value } } }
  if (seg === 'u' && HANDLE.test(value.replace(/^@/, ''))) {
    const handle = value.replace(/^@/, '')
    return { kind: 'profile', value: handle, ref: refOk, href: { pathname: '/u/[handle]', params: { handle } } }
  }
  return null
}

/** What the link-resolution API says (GET /links/{token}). `unavailable` covers deleted / private / blocked / unapproved: the
 *  server collapses them so the client cannot tell WHY (no title, no image, no author — §12.2). */
export type LinkResolution =
  /** `handle`: the profile's username when the server says it (a guest opens a profile by username, not by id). */
  | { status: 'ok'; type: 'POST' | 'REEL' | 'PROFILE' | 'RESEARCH'; id: string; handle?: string | null }
  | { status: 'unavailable' }

export function resolutionHref(r: LinkResolution, guest = false): { pathname: string } {
  if (r.status !== 'ok') return { pathname: '/content-unavailable' }
  if (r.type === 'REEL') return { pathname: `/reels/${r.id}` }
  if (r.type === 'PROFILE') {
    /* A guest opens a profile by USERNAME (the public API has no profile-by-id): no username, no profile. */
    if (guest) return r.handle ? { pathname: `/u/${encodeURIComponent(r.handle)}` } : { pathname: '/content-unavailable' }
    return { pathname: `/user/${r.id}` }
  }
  /* Research is not public: a guest gets the one "not available" screen. */
  if (r.type === 'RESEARCH') return guest ? { pathname: '/content-unavailable' } : { pathname: `/research/${r.id}` }
  return { pathname: `/post/${r.id}` }
}


/* ---- guest-mode links ---------------------------------------------------------------------------------------------
   Same two-segment shape and the same host rules as the share links; the path itself goes through the core's route table,
   so a hostile id, a dot-dot or a fourth segment never becomes an in-app path. Only these heads open the app. */
const GUEST_HEADS: ReadonlySet<string> = new Set(['reels', 'tags', 'shop', 'store', 'about', 'terms', 'privacy', 'help'])

/** An in-app path for a /reels, /tags, /shop, /store, /about, /terms, /privacy or /help link on our host (or the app scheme), else null. */
export function parseGuestLink(url: unknown, hosts: readonly string[] = DEFAULT_LINK_HOSTS): string | null {
  if (typeof url !== 'string' || url.length > 2048) return null
  const u = split(url)
  if (!u) return null
  const web = u.scheme === 'https:' && hosts.some(h => u.host === h.toLowerCase())
  if (!web && u.scheme !== APP_SCHEME) return null
  if (u.path.length === 0 || u.path.length > 2 || !GUEST_HEADS.has(u.path[0])) return null
  const route = parseRoute('/' + u.path.join('/'))
  if (!route || !route.open) return null
  const [base] = route.path.split('?')
  return base
}
