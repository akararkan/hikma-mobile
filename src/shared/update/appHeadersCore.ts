/* =========================================================
   The two headers every API request from the apps carries
   (docs/update/BRIEF.md 5.6 and 5.10):

       X-App-Version   2.0.0        the installed version (no build number, no suffix)
       X-App-Platform  ios | android

   NOTHING else about the person or the phone is sent for this feature:
   no install id, no device id, no OS version, no advertising id. A
   source scan in features/update/lib/__tests__/privacy.test.mjs keeps
   it that way.

   An unknown version (the "0.0.0" the version reader falls back to) is
   NOT sent: the server would read it as a very old app and refuse it
   (HTTP 426). A missing header is allowed unless the policy says otherwise.
   ========================================================= */
import { parseVersion } from '@nibras/update-core'

export type AppHeaders = Record<string, string>

export function appHeaders(version: unknown, os: unknown): AppHeaders {
  if (os !== 'ios' && os !== 'android') return {}
  if (typeof version !== 'string') return {}
  const v = parseVersion(version)
  if (!v || v.every(n => n === 0)) return {}
  return { 'X-App-Version': version, 'X-App-Platform': os }
}
