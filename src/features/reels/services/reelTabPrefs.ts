/* The last Reels tab the viewer used (For you or Following; an older stored Latest reads as For you), remembered on the device. */
import { storage } from '@/shared/storage/storage'
import { normalizeFeedTab, type FeedTab } from '@/features/reels/lib/reelTabs'

const KEY = 'nb_reels_tab_v2'

export function loadFeedTab(): FeedTab {
  try { return normalizeFeedTab(storage.getItem(KEY)) } catch { return 'for-you' }
}

export function saveFeedTab(tab: FeedTab): void {
  try { storage.setItem(KEY, tab) } catch { /* the in-memory choice still holds for this session */ }
}
