/* =========================================================
   app-update — the JS face of the local Android module (Google Play
   in-app updates; docs/update/BRIEF.md 4.5, docs/update/NATIVE.md).

   `requireOptionalNativeModule` answers null when the module is not in
   the installed binary (a dev client built before this module existed,
   iOS, web): there is nothing to catch and nothing to report, and the
   update feature falls back to the store link (the same shape as
   shared/platform/network.js and modules/video-composer).
   ========================================================= */
import { requireOptionalNativeModule } from 'expo-modules-core'

/** The native object (also an event emitter), or null when the binary does not have it. */
export function getNativeAppUpdate(): unknown | null {
  try {
    return requireOptionalNativeModule('AppUpdate') ?? null
  } catch {
    return null
  }
}
