/* =========================================================
   env — the React Native stand-in for `import.meta.env`
   ---------------------------------------------------------
   `import.meta.env` is a Vite compile-time substitution. Metro
   does not perform it, so every `import.meta.env.X` in the
   copied source is either a syntax error or `undefined` at
   runtime. Every call site is rewritten to read from HERE.

   Expo SDK 57 inlines `process.env.EXPO_PUBLIC_*` at build time
   (the Babel preset substitutes the literal), which is the exact
   equivalent of what Vite did for `VITE_*`. Put overrides in a
   `.env` at the project root; the defaults below are the ones the
   web app ships with, so the app runs with no .env at all.

   NOTE: EXPO_PUBLIC_* values are baked into the bundle and are
   readable by anyone with the app. Nothing secret goes here — the
   web app had the same property.
   ========================================================= */

import { Platform } from 'react-native'
import * as Device from '@/shared/device/device'

const bool = (v, dflt) => (v == null || v === '' ? dflt : String(v).toLowerCase() === 'true')

/* The backend origin. UNLIKE the web app there is no "empty means
   relative" mode: a native app has no origin to be relative TO, so
   this must always be an absolute URL.

   The backend runs LOCALLY on :8080. `localhost` inside an Android
   emulator is the emulator itself, not the machine running the server —
   10.0.2.2 is the emulator's alias for the host, so a localhost URL is
   rewritten there. A physical device can't use that alias: over USB it uses
   `adb reverse` (see below), over Wi-Fi the machine's LAN IP in `.env`. */
const rawBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:8080'
/* The 10.0.2.2 alias exists ONLY inside an Android emulator. A physical phone
   keeps `localhost` as written, which is what makes a USB-cable setup work with
   no LAN IP to chase (DHCP reshuffles it, and the app then talks to the wrong
   machine — or to the phone itself):

       adb reverse tcp:8080 tcp:8080

   maps the phone's localhost:8080 to the dev machine's backend. Over Wi-Fi,
   put the machine's LAN IP in `.env` instead. */
export const API_BASE_URL = Platform.OS === 'android' && !Device.isDevice
  ? rawBaseUrl.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/, '$110.0.2.2')
  : rawBaseUrl

/* ---- networking guard (docs/NET_SECURITY.md, shared/net/guard.ts) ----
   NET_URL_GUARD: what happens when an outgoing URL breaks a transport rule (plain http to a real host, a
   credential-looking name in the query string, an unknown host):
       report  (default) — one redacted log line, the request still goes;
       enforce           — the request is refused;
       off               — no check.
   API_EXTRA_HOSTS: further hosts of OURS that may receive the Authorization header (a separate realtime or
   media host). The host of EXPO_PUBLIC_API_BASE_URL is always one; everything else never gets the header.
   SIGNED_URL_HOSTS: object-storage hosts that receive presigned URLs (a signature in the query is expected
   there, and the Authorization header is never sent to them). Comma-separated host names, no scheme. */
const hostList = (v) => String(v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
export const NET_URL_GUARD = String(process.env.EXPO_PUBLIC_NET_URL_GUARD || 'report').toLowerCase()
export const API_EXTRA_HOSTS = hostList(process.env.EXPO_PUBLIC_API_EXTRA_HOSTS)
export const SIGNED_URL_HOSTS = hostList(process.env.EXPO_PUBLIC_SIGNED_URL_HOSTS)

/* Mock mode — the whole app off src/mocks/http/data.json, no backend.
   A device-local override lives in storage under `ika_mock` and wins
   over this; see src/shared/api/mockFlag.js. */
export const USE_MOCK = bool(process.env.EXPO_PUBLIC_USE_MOCK, false)
export const MOCK_LANG = process.env.EXPO_PUBLIC_MOCK_LANG || 'en'   // en | ar | ku | tr
export const MOCK_DELAY_MS = Number(process.env.EXPO_PUBLIC_MOCK_DELAY_MS ?? 220) || 0

/* Sent with consent writes and read by the version gate. Left EMPTY on
   purpose: lib/version.js falls back to expo-constants (app.json `version`),
   which is the number the store actually ships and therefore the one worth
   comparing against the backend's minSupportedVersion. Set this only when a
   release pipeline stamps its own. */
export const APP_VERSION = process.env.EXPO_PUBLIC_APP_VERSION || ''
export const APP_BUILD = process.env.EXPO_PUBLIC_APP_BUILD || ''

/* The WEB app's public origin. A QR code has to be openable by a stranger's
   camera, which means an https link — a custom scheme only resolves on a phone
   that already has the app. lib/qrToken.js paints this; the native app's own
   `ikamobileapp://` deep link is the secondary form. */
export const WEB_ORIGIN =
  (process.env.EXPO_PUBLIC_WEB_ORIGIN || '').replace(/\/$/, '')

/* Web Push VAPID key — WEB ONLY. On native, push is APNs/FCM via
   expo-notifications; the notification-settings panel must register a
   device token instead of a PushSubscription. Kept so the copied
   settings panel still imports something. */
export const VAPID_PUBLIC_KEY = ''
