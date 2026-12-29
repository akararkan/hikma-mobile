/* =========================================================
   Incoming system URL → router path (brief §12.3 "Paths").

   expo-router calls `redirectSystemPath` for every URL the OS hands the app.
   Rules:
     · https://<our web domain>/p|r|u/…   → the matching in-app route (the screen resolves the opaque token server-side);
     · /reels/{id}, /tags/{tag}, /shop, /store/{id}, /about, /terms, /privacy, /help (guest mode, checked by the guest core's route table) → the same in-app path;
     · any OTHER page on our domain       → "/" (only the share paths open the app; the rest of the website stays in the browser);
     · everything else (the app's own scheme, dev-client launch URLs, notification routes) → unchanged.
   Pure so it is unit-tested; the route file only re-exports it.
   ========================================================= */
import { DEFAULT_LINK_HOSTS, parseGuestLink, parseIncomingLink } from './linkParse.ts'
import { noteLinkOpened } from '../../../shared/update/busyPort.ts'

export interface SystemPathArgs { path: string; initial: boolean }

const isOurWebUrl = (path: string, hosts: readonly string[]) => {
  const m = /^https:\/\/([^/?#@]*)/i.exec(path)
  return !!m && hosts.some(h => m[1].toLowerCase().replace(/:\d+$/, '') === h.toLowerCase())
}

export function redirectPath(path: string, hosts: readonly string[] = DEFAULT_LINK_HOSTS): string {
  if (typeof path !== 'string') return '/'
  if (!isOurWebUrl(path, hosts)) return path
  const link = parseIncomingLink(path, hosts)
  if (!link) return parseGuestLink(path, hosts) ?? '/'     // /reels/{id}, /tags/{tag}, /about ... or Home
  const seg = link.kind === 'post' ? 'p' : link.kind === 'reel' ? 'r' : 'u'
  return `/${seg}/${encodeURIComponent(link.value)}${link.ref ? `?ref=${encodeURIComponent(link.ref)}` : ''}`
}

export function redirectSystemPath({ path }: SystemPathArgs): string {
  /* A link opened the app: no update prompt until its content is on screen (docs/update/BRIEF.md 4.8). */
  if (typeof path === 'string' && path !== '' && path !== '/') noteLinkOpened()
  try { return redirectPath(path) } catch { return '/' }
}
