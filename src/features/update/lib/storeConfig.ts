/* =========================================================
   The app's own store identifiers: the ONE place they are written.
   Store links are built from these and from nothing else
   (docs/update/BRIEF.md 5.7): never from the policy, the notes or
   any server answer.

   TODO(owner): put the numeric App Store id of Nibras in
   APPLE_APP_ID (App Store Connect -> App Information -> Apple ID,
   6 to 12 digits), or set EXPO_PUBLIC_APPLE_APP_ID in the release
   build. It is deliberately EMPTY: an id must never be invented.
   While it is empty, iOS has no store link, so the Update button is
   hidden and a forced person sees "Could not open the store." with
   Check again and Help (never a broken button).

   The Android package and the iOS bundle id are read from the app
   config (app.json: android.package, ios.bundleIdentifier).
   ========================================================= */
export const APPLE_APP_ID: string = ''

/** The Apple id the build carries: the constant above, or the release pipeline's own variable. Trimmed; never from the network. */
export function appleAppId(env: string | undefined = process.env.EXPO_PUBLIC_APPLE_APP_ID): string {
  const fromEnv = typeof env === 'string' ? env.trim() : ''
  return fromEnv || APPLE_APP_ID
}
