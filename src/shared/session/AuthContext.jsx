/* =========================================================
   Auth context — current user, sign in/up/out, route guard.
   The current user comes from the login response and /users/me.
   ---------------------------------------------------------
   RN PORT. The state machine, the proactive-refresh timer, and
   hasRole/isPlatformAdmin are unchanged. Two things had to move:

     1. `window.addEventListener('ika:auth-expired')` →
        `on(AUTH_EXPIRED)` from ../platform/appEvents.js. This is
        load-bearing: it is how a dead session at the HTTP layer
        reaches the navigator without api/ importing UI.

     2. `RequireAuth` / `RequireRole` were react-router components
        that rendered a <Navigate>. There is no react-router here.
        They are replaced by HOOKS — `useAuthGate()` and
        `useRoleGate(roles)` — which return a verdict
        ('loading' | 'allow' | 'deny') and leave the redirect and
        the refusal copy to the screen. That is the right split on
        native anyway: expo-router redirects with <Redirect> or
        router.replace() from inside a screen, and the refusal
        surface is a real screen, not a <div>.
   ========================================================= */
import React from 'react'
import { api, session, adapters } from '@/shared/api/index'
import { on, emit, AUTH_EXPIRED, SIGNED_OUT, PREFS_EVENT } from '@/shared/platform/appEvents.js'
import { takeSignedOutReason } from '@/shared/api/http.js'
/* What leaves the device when a session ends, and the owner check when one starts (docs/NET_SECURITY.md). */
import { claimDeviceFor, clearOnSessionExpired, clearOnSignOut, noteSessionOwner } from '@/shared/session/signOutCleanup.ts'
import { mark } from '@/shared/perf/marks'
import { push } from '@/shared/push'
import { clearBrandMoment, queueBrandMoment } from '@/shared/lib/brandMoment'
import { resetBootBrand } from '@/shared/lib/bootBrand'
import { holdsRole } from '@/shared/lib/roles'
import { whenFirstPrefsSettled } from '@/shared/theme/prefs'

/* After a refresh that could not reach the server: schedule() subtracts its 60 s safety margin, so this is a 2-minute wait. */
const REFRESH_RETRY_SECONDS = 180

const AuthCtx = React.createContext(null)
export const useAuth = () => React.useContext(AuthCtx)

export function AuthProvider({ children }) {
  const [user, setUser] = React.useState(() => adapters.meFrom(session.getUser()))
  const [ready, setReady] = React.useState(!session.isAuthed())   // ready once we know auth state
  React.useEffect(() => { if (ready) mark('auth_ready') }, [ready])
  /* Mirrors `session.isAuthed()` into React state. On web this was read
     straight off localStorage during render, which happened to work because
     every sign-out also triggered a navigation. Here the value has to be
     STATE or the tree never re-renders when endSession() clears the token
     from outside React, and a signed-out user keeps seeing the app. */
  const [signedIn, setSignedIn] = React.useState(() => session.isAuthed())
  /* Why the user landed on the auth screen ('your session expired', or the
     stronger copy after a detected token reuse). http.js parks it; the auth
     screen reads it once on mount. */
  const [signedOutReason, setSignedOutReason] = React.useState(null)
  const refreshTimer = React.useRef(null)

  // Proactive refresh: rotate the token ~60s before it expires so it never
  // lapses mid-request, rescheduling from each refresh's own expiresIn.
  // (The reactive 401 interceptor in http.js is the safety net if this misses.)
  const scheduleRefresh = React.useCallback(function schedule(expiresIn) {
    clearTimeout(refreshTimer.current)
    const secs = Math.max(30, (Number(expiresIn) || 3600) - 60)
    refreshTimer.current = setTimeout(() => {
      api.auth.refresh()
        .then(res => schedule(res?.expiresIn))            // chain the next one (self-ref, stays stable)
        .catch((e) => {
          /* Could not REACH the server (offline, timeout, 5xx): the session is still good, so the timer
             must not simply die — try again in two minutes. A REJECTED refresh is a dead session: the
             reactive path in http.js ends it on the next request, with the right sign-out copy. */
          if (e?.reason === 'unreachable') schedule(REFRESH_RETRY_SECONDS)
        })
    }, secs * 1000)
  }, [])

  // On boot, if a token exists, refresh the current user + arm the refresh timer.
  // A returning user's gate answer is knowable SYNCHRONOUSLY — token and cached
  // user are both on disk — so `ready` must not wait on the /users/me round
  // trip: that held the first frame for a network RTT on every warm start, and
  // on a dead network for the OS socket timeout. /me still runs as a background
  // refresh; a revoked session still bounces via AUTH_EXPIRED. Only the
  // authed-with-NO-cached-user boot (a wiped cache) waits, raced with a short
  // deadline so a dead network cannot pin the splash past BootGate's hatch.
  React.useEffect(() => {
    if (!session.isAuthed()) { setReady(true); return }
    /* An install from before the owner marker existed gets one for the account that is signed in. */
    noteSessionOwner(session.getUser()?.id)
    /* UI-M-005: the account's appearance / accessibility / language block was
       only ever read when a settings screen wrote it, so a returning user's
       theme, text size and direction never synced from the server. Ask
       ThemeProvider to re-read it once a session is known. Deferred a tick:
       this is a CHILD effect, and child effects run before ThemeProvider's
       own effect has subscribed to the event. */
    const prefsTick = setTimeout(() => emit(PREFS_EVENT), 0)
    let alive = true
    let deadline = null
    if (session.getUser()) {
      /* A device with no cached account prefs holds the first frame until the language/theme arrive (≤1.5 s, once),
         so the first screen is not laid out in the wrong language and then re-laid out (UI-M-011). */
      void whenFirstPrefsSettled().then(() => { if (alive) setReady(true) })
    }
    else deadline = setTimeout(() => { if (alive) setReady(true) }, 3000)
    api.auth.me()
      .then(u => { if (alive && u) setUser(u) })
      .catch(() => { /* keep cached user if /me unavailable */ })
      .finally(() => { void whenFirstPrefsSettled().then(() => { if (alive) setReady(true) }) })
    scheduleRefresh()
    return () => { alive = false; clearTimeout(deadline); clearTimeout(prefsTick) }
  }, [scheduleRefresh])

  // The HTTP layer fires this when a refresh fails / the token is revoked:
  // drop the user so the gate bounces to the auth screen.
  React.useEffect(() => {
    const off = on(AUTH_EXPIRED, () => {
      clearTimeout(refreshTimer.current)
      /* Server state (query cache in memory and on disk, cached images) leaves with the session. The
         person's own drafts stay — under the owner marker, so only the same account ever sees them again. */
      clearOnSessionExpired()
      setUser(null)
      setSignedIn(false)
      setSignedOutReason(takeSignedOutReason())
      /* A session that died on its own gets the reason copy on the sign-in
         screen, never a farewell curtain — the app did not say goodbye, it
         was shown the door. */
      clearBrandMoment()
      /* A session that dies on its own hands the boot splash back — the
         NEXT cold start re-plays the full reveal instead of skipping it. */
      resetBootBrand()
      /* No session left to hand the push token back with — poison the local
         cache so the NEXT sign-in re-registers instead of short-circuiting
         on a token the backend no longer has a live row for. */
      push.invalidateRegistration()
    })
    return () => { off(); clearTimeout(refreshTimer.current) }
  }, [])

  /* Every mutator below is identity-stable (they touch only refs, setters and
     each other), so an effect that lists e.g. refreshUser in its deps re-runs
     when the session changes, not on every provider render. */
  const adopt = React.useCallback((u, expiresIn) => {
    /* BEFORE any signed-in state flips: if this device last held a different account's data (or we cannot
       tell whose), it is wiped now — synchronously, so no screen of the new session can read it. */
    claimDeviceFor(u?.id ?? session.getUser()?.id)
    setUser(u || adapters.meFrom(session.getUser()))
    setSignedIn(session.isAuthed())
    setSignedOutReason(null)
    scheduleRefresh(expiresIn)
    /* UI-M-005: a fresh sign-in (new device, other account) applies the
       account's own theme / text size / language straight away. */
    emit(PREFS_EVENT)
  }, [scheduleRefresh])

  /* Returns the MFA challenge instead of a session when the account has 2FA on
     (the response carries mfaRequired + a short-lived mfaToken and no tokens at
     all). The caller shows a code screen and finishes with completeTwoFactor —
     signedIn stays false in between, which is the honest state. */
  const login = React.useCallback(async (fields) => {
    const res = await api.auth.login(fields)
    if (res?.mfaRequired) return res
    adopt(res.user, res.expiresIn)
    /* The curtain is queued HERE, by the thing that caused it. It used to be
       inferred from a gate transition inside (app)/_layout, which never
       happened — see lib/brandMoment.js for the whole story. */
    queueBrandMoment('welcome')
    return res
  }, [adopt])
  /** Redeem the challenge with a TOTP or recovery code → real session. */
  const completeTwoFactor = React.useCallback(async ({ mfaToken, code }) => {
    const { user: u, expiresIn } = await api.auth.loginTwoFactor({ mfaToken, code })
    adopt(u, expiresIn)
    queueBrandMoment('welcome')
  }, [adopt])
  const register = React.useCallback(async (fields) => {
    const { user: u, expiresIn } = await api.auth.register(fields)
    adopt(u, expiresIn)
    /* Queued now, claimed much later: register() flips the session while the
       user is still in verify-email and onboarding, and the app shell they
       will finally land in does not exist yet. The slot waits for it. */
    queueBrandMoment('arrival')
  }, [adopt])
  /* The phone sign-up's POST /signup/complete answers with the usual AuthResponse. Same storing and same state flip as
     register(); the account is new, so the arrival moment is queued the same way. */
  const completeSignup = React.useCallback((authResponse) => {
    const { user: u, expiresIn } = api.auth.adoptAuthResponse(authResponse)
    adopt(u, expiresIn)
    queueBrandMoment('arrival')
  }, [adopt])
  const signOut = React.useCallback(() => {
    clearTimeout(refreshTimer.current); setUser(null); setSignedIn(false)
    /* Deliberate, so it earns the farewell. The involuntary path (AUTH_EXPIRED)
       clears the slot instead. */
    queueBrandMoment('farewell')
    /* Everything private leaves the device: in-flight requests cancelled, query cache (memory + disk),
       every storage key that is not a device setting, cached images. */
    clearOnSignOut()
    /* Voluntary sign-out — per-account caches (social edges, mutes) listen for
       this. AUTH_EXPIRED only covers the involuntary path, and a second
       account must not inherit the first's cached relationships. */
    emit(SIGNED_OUT)
  }, [])
  /* Hand the push token back BEFORE the session goes away.
     A token left registered keeps this phone on the account's delivery list:
     the next person to sign in here receives the previous user's message and
     call notifications, on the lock screen, with their names in them. It has
     to run before the logout call, because deleting the row needs the session
     that owns it — and it must never be able to block the sign-out itself,
     hence the swallow. (The backend also purges by `sid` when a session is
     revoked; this is the client half of the same contract.) */
  const dropPushToken = React.useCallback(async () => {
    try { await push.disable() } catch { /* signing out matters more */ }
  }, [])
  const logout = React.useCallback(async () => {
    clearTimeout(refreshTimer.current); await dropPushToken(); await api.auth.logout(); signOut()
  }, [signOut, dropPushToken])
  const logoutEverywhere = React.useCallback(async () => {
    clearTimeout(refreshTimer.current); await dropPushToken(); await api.auth.logoutAll(); signOut()
  }, [signOut, dropPushToken])
  const refreshUser = React.useCallback(async () => {
    try { const u = await api.auth.me(); if (u) setUser(u) } catch { /* keep current */ }
  }, [])

  /** Read-and-clear — the auth screen calls this once so the "why am I here?"
   *  line does not persist into the next sign-in attempt. */
  const consumeSignedOutReason = React.useCallback(() => {
    const r = signedOutReason
    if (r) setSignedOutReason(null)
    return r
  }, [signedOutReason])

  /* The value's identity only moves when auth state actually moves — every
     useAuth() consumer (each tab item included) is downstream of it. */
  const value = React.useMemo(() => ({
    user, ready, signedIn, signedOutReason, consumeSignedOutReason,
    login, completeTwoFactor, register, completeSignup, logout, logoutEverywhere, refreshUser, setUser,
  }), [
    user, ready, signedIn, signedOutReason, consumeSignedOutReason,
    login, completeTwoFactor, register, completeSignup, logout, logoutEverywhere, refreshUser,
  ])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

/* -------------------------------------------------------------
   Gates.

   Hooks, not components: on native the redirect belongs to the
   screen (expo-router's <Redirect> or router.replace), and the
   refusal surface is a real screen rather than a div. Both return
   'loading' until the boot /users/me settles, because routing on
   an unknown auth state flashes the wrong screen.
   ------------------------------------------------------------- */

/** 'loading' | 'allow' | 'deny' — deny means "sign in first". */
export function useAuthGate() {
  const { signedIn, ready } = useAuth()
  if (!ready) return 'loading'
  return signedIn ? 'allow' : 'deny'
}

/** 'loading' | 'allow' | 'deny' — deny here is FINAL. A rights refusal is not
 *  a wrong address, so the screen should render the refusal in place and offer
 *  no retry, matching how every admin-only panel already answers a 403. */
export function useRoleGate(roles) {
  const { user, ready } = useAuth()
  if (!ready) return 'loading'
  return hasRole(user, roles) ? 'allow' : 'deny'
}

/* -------------------------------------------------------------
   PLATFORM roles. Not to be confused with a conversation role
   (OWNER/ADMIN/MEMBER inside one conversation) — that one is per-room
   and lives on the conversation object.

   One helper (shared/lib/roles.ts) so two hand-rolled gates can't
   drift apart. Compared case-insensitively — the role arrives from
   two places (the login response and /users/me). There are two
   roles, USER and ADMIN; anything else from an older server reads
   as USER, and a gate naming a removed role matches nobody.
   ------------------------------------------------------------- */
export const PLATFORM_ADMIN_ROLES = ['ADMIN']

export function hasRole(user, ...roles) { return holdsRole(user, ...roles) }

export const isPlatformAdmin = (user) => hasRole(user, PLATFORM_ADMIN_ROLES)
