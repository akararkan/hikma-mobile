/* =========================================================
   The guest feature's stores, wired to the real device:
   the keychain (guest id, intent) and plain storage (nudge
   counters, watch events, under the kept prefix `nibras.guest.`).

   Nothing else in the feature touches storage.
   ========================================================= */
import { secureStorage, storage } from '@/shared/storage/storage.js'
import * as Crypto from '@/shared/device/crypto'
import { createGuestIdStore } from './guestId'
import { createIntentStore } from './intentStore'
import { createNudgeStore } from './nudgeStore'
import { createWatchStore } from './watchStore'
import type { KeyValue } from './keyValue'

const secure: KeyValue = {
  get: k => secureStorage.getItem(k),
  set: (k, v) => secureStorage.setItem(k, v),
  remove: k => secureStorage.removeItem(k),
}
const plain: KeyValue = {
  get: k => storage.getItem(k),
  set: (k, v) => storage.setItem(k, v),
  remove: k => storage.removeItem(k),
}
const now = (): number => Date.now()

export const guestIdStore = createGuestIdStore(secure, () => Crypto.getRandomBytes(16))
export const intentStore = createIntentStore(secure, now)
export const nudgeStore = createNudgeStore(plain, now)
export const watchStore = createWatchStore(plain, now)

/** The guest session is over (an account now exists): nothing of it stays, except what the interests step still needs. */
export function forgetGuestId(): void { guestIdStore.forget() }
export function forgetCounters(): void { nudgeStore.clear() }

const THEME_KEY = 'nibras.guest.theme'
export type GuestTheme = 'SYSTEM' | 'LIGHT' | 'DARK'
/** The appearance a guest chose on this device (the account's own setting takes over after sign-in). */
export function readGuestTheme(): GuestTheme | null {
  const v = plain.get(THEME_KEY)
  return v === 'SYSTEM' || v === 'LIGHT' || v === 'DARK' ? v : null
}
export function saveGuestTheme(theme: GuestTheme): void { plain.set(THEME_KEY, theme) }
