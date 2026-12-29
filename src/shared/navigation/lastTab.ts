/* =========================================================
   The tab a signed-in person was on last (docs/guest/BRIEF.md 4.1:
   "members land on their last tab"). One short word on this device,
   in the same names the guest core uses; never sent anywhere, and
   kept across sign-out (it names a place, not a person).
   ========================================================= */
import { storage } from '@/shared/storage/storage.js'

export const LAST_TAB_KEY = 'nb_last_tab_v1'
const BY_ROUTE: Readonly<Record<string, string>> = { reels: 'reels', index: 'home', explore: 'explore', chat: 'chats', profile: 'me' }

/** A tab screen name (`index`, `chat`...) became the selected one. */
export function rememberTab(routeName: string): void {
  const v = BY_ROUTE[routeName]
  if (!v) return
  try { storage.setItem(LAST_TAB_KEY, v) } catch { /* a lost preference is not an error */ }
}

export function readLastTab(): string | null {
  try { return storage.getItem(LAST_TAB_KEY) } catch { return null }
}
