/* =========================================================
   The guest id: 16 random bytes, base64url, 22 characters
   (docs/guest/BRIEF.md 5.5). Made once on the device and kept in the
   keychain. It is NOT derived from the device, the network or an
   account, it is not linked to the account at sign-up, and its only
   job is the server's per-device request counter.

   Pure over a key-value store and a random-bytes function, so the
   rules are tested under Node (the app wires the keychain and
   expo-crypto in lib/deviceStores.ts).
   ========================================================= */
import { generateGuestId, isValidGuestId } from '@nibras/guest-core'
import type { KeyValue } from './keyValue'

const ID_KEY = 'nibras.guest.id'

export function createGuestIdStore(kv: KeyValue, random16: () => Uint8Array) {
  let memo: string | null = null
  return {
    /** The id of this device, made on first use. A stored value that is not a valid id is replaced. */
    get(): string {
      if (memo) return memo
      const have = kv.get(ID_KEY)
      if (isValidGuestId(have)) { memo = have; return have }
      const r = generateGuestId(random16())
      if (!r.ok) throw new Error('guest id: the random source gave the wrong number of bytes')
      kv.set(ID_KEY, r.value)
      memo = r.value
      return r.value
    },
    /** Forget the id (after sign-up: a member does not carry a guest id). The next guest session makes a new one. */
    forget(): void { memo = null; kv.remove(ID_KEY) },
  }
}
