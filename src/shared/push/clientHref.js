/* Server href grammar → client route. Shared by the notification inbox and
   the push-tap handler. */
/* ---------------------------------------------------------
   Deep links. The server's `deepLink` uses API-side resource
   paths; three differ from this client's routes and are
   rewritten, two (comments, answers) have no client route at
   all — those rows render un-clickable rather than bouncing
   off the router's catch-all redirect to Home.
   --------------------------------------------------------- */
const LINK_REWRITE = [
  [/^\/users\//, '/u/'],
  [/^\/questions\//, '/qna/'],
  [/^\/researches\//, '/research/'],
]
const UNROUTABLE = /^\/(comments|answers)\//

/** Server href grammar → this client's route, or null when there is no route
 *  to give. The ONE home for the mapping: the inbox rows below and the
 *  push-tap handler (lib/pushNotify.ts) both go through here — a href that
 *  routes from the inbox but 404s from a lock-screen tap of the very same
 *  notification reads as a random bug. */
export function clientHrefOf(href, ctx = {}) {
  if (typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//')) return null   // `//host/…` is protocol-relative: never a route
  if (UNROUTABLE.test(href)) return null
  /* Notifications v2 `route` grammar (docs/notifications/NOTIFICATIONS_SHARE_CHAT_CONTRACT.md §0) — the cases whose shape
     differs from this client's routes. `meId` / `actorId` come from the caller (the session / the payload). */
  const me = ctx.meId ? encodeURIComponent(String(ctx.meId)) : null
  if (href === '/users/me/followers') return me ? `/user/${me}/followers` : null
  if (href === '/follow-requests') return '/settings/privacy/follow-requests'
  if (/^\/announcements\//.test(href)) return '/notifications'
  let m = /^\/create\/uploads\/([^/?#]+)/.exec(href)
  if (m) return `/create/uploads?job=${m[1]}`
  m = /^\/stories\/([^/?#]+)/.exec(href)
  if (m) {
    const owner = ctx.storyOwnerId || ctx.meId
    return owner ? `/story/${encodeURIComponent(String(owner))}?id=${m[1]}` : null
  }
  for (const [re, to] of LINK_REWRITE) if (re.test(href)) return href.replace(re, to)
  return href
}

