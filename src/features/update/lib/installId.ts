/* =========================================================
   The install id (docs/update/BRIEF.md 5.5): 16 random bytes,
   base64url, 22 characters, made once at first launch and kept on
   this device. It decides only whether THIS install is inside an
   ordinary update's rollout (rolloutBucket), on the phone. It is
   NEVER sent anywhere, never logged, never put in a header, and it
   is not the guest id (a separate value from the same generator).

   Hermes has no Buffer: the encoder is the guest core's hand-written
   one. The key is under the kept prefix `nibras.update.` so sign-up
   and sign-out do not wipe it (shared/session/signOutCleanup.ts).
   ========================================================= */
import { generateGuestId } from '@nibras/guest-core'
import { INSTALL_ID_RE } from '@nibras/update-core'
import type { KeyValue } from './keyValue'

export const UPDATE_KEY_PREFIX = 'nibras.update.'
export const INSTALL_ID_KEY = `${UPDATE_KEY_PREFIX}installId`

export function createInstallIdStore(kv: KeyValue, random16: () => Uint8Array) {
  let memo: string | null = null
  return {
    /** The id of this install, made on first use. A stored value that is not 22 base64url characters is replaced. Null only if no random source works. */
    get(): string | null {
      if (memo) return memo
      let have: string | null = null
      try { have = kv.get(INSTALL_ID_KEY) } catch { have = null }
      if (have && INSTALL_ID_RE.test(have)) { memo = have; return have }
      let made: string | null = null
      try {
        const r = generateGuestId(random16())
        made = r.ok ? r.value : null
      } catch { made = null }
      if (!made) return null          // no id: the rollout counts this install only at 100% (decideUpdate)
      try { kv.set(INSTALL_ID_KEY, made) } catch { /* kept in memory for this run */ }
      memo = made
      return made
    },
  }
}
