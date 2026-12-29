/* =========================================================
   appEvents — the RN stand-in for window.dispatchEvent
   ---------------------------------------------------------
   The web app used the DOM as a global event bus in a handful of
   places. There is no `window` on native, so those become this
   tiny emitter. Same names, same payloads, so the subscribers
   read almost identically.

   WHO USES IT
     'ika:auth-expired'  http.js endSession()  → AuthContext drops the user
     'ika:signed-out'    AuthContext signOut() → per-account caches reset
                         (VOLUNTARY logout — auth-expired only covers the
                         involuntary path, and a second account must not
                         inherit the first's cached relationship edges)
     'ika:prefs'         theme/prefs.ts        → chatPrefs / mediaTier invalidate
     'ika:private-data-cleared'  session/signOutCleanup.ts → in-memory copies of
                         private keys are dropped (chat drafts, played voice
                         notes, chat / media preference caches)

   The web also bussed 'ika:compose' here. On native the composer is a
   route, so ComposeFab and every other entry point push '/compose'
   directly — there is no event, and no subscriber waiting for one.

   The auth one is load-bearing: it is how a dead session at the
   HTTP layer reaches the navigator without api/ importing UI.
   ========================================================= */

const listeners = new Map()   // name → Set<fn>

/** @returns {() => void} unsubscribe — call it in the effect cleanup. */
export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set())
  listeners.get(name).add(fn)
  return () => off(name, fn)
}

export function off(name, fn) { listeners.get(name)?.delete(fn) }

export function emit(name, detail) {
  /* Fan over a SNAPSHOT: a subscriber is allowed to unsubscribe from
     inside its own handler (AuthContext does exactly that), and one
     broken subscriber must not starve the rest. */
  for (const fn of [...(listeners.get(name) || [])]) {
    try { fn({ type: name, detail }) } catch { /* a broken subscriber is its own problem */ }
  }
}

export const AUTH_EXPIRED = 'ika:auth-expired'
export const SIGNED_OUT = 'ika:signed-out'
export const PREFS_EVENT = 'ika:prefs'
/** shared/session/signOutCleanup.ts just removed the private keys from storage (sign-out, or a different account
 *  signing in). A module that keeps a private key's value IN MEMORY must drop its copy here — or its next write
 *  puts the previous account's data back on disk. */
export const PRIVATE_DATA_CLEARED = 'ika:private-data-cleared'

/** A queued publish that survived an app restart finished (detail: { kind, targetId }). Feeds listen and refetch. */
export const CONTENT_PUBLISHED = 'ika:content-published'

/** The API answered 401 to a request that carried no token: a guest reached for something that needs an account.
 *  features/guest listens and opens the gate sheet (generic copy). Sent by http.js. */
export const GATE_NEEDED = 'nibras:gate-needed'
