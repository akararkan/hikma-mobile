/* =========================================================
   Opening the store (docs/update/BRIEF.md 4.6, 5.7).

   The link is built by storeLink() from the app's OWN ids
   (lib/storeConfig.ts and the app config) and from nothing a server
   sent. Try the primary link; if that fails, the https fallback; if
   that fails, say "Could not open the store." (the caller shows it).

   A missing or odd id (no Apple id yet) gives `unavailable`, and the
   UI hides the Update button instead of opening anything.
   ========================================================= */
import { storeLink, type Platform, type StoreIds } from '@nibras/update-core'

export type OpenStoreResult = 'opened' | 'fallback' | 'unavailable' | 'failed'

export interface Opener {
  /** Open a URL; resolves when the OS took it, rejects when it could not. */
  open(url: string): Promise<void>
}

/** Can a link be built at all? The Update button is shown only when it can (or when Play can do the update itself). */
export function canBuildStoreLink(platform: Platform, ids: StoreIds): boolean {
  return storeLink(platform, ids).ok
}

export async function openStore(platform: Platform, ids: StoreIds, opener: Opener): Promise<OpenStoreResult> {
  const link = storeLink(platform, ids)
  if (!link.ok) return 'unavailable'
  try { await opener.open(link.value.primary); return 'opened' } catch { /* try the https page */ }
  try { await opener.open(link.value.fallback); return 'fallback' } catch { return 'failed' }
}
