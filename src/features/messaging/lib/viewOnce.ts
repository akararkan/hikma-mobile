/* View-once status (pure — unit-tested). Backend CHAT_MEDIA_LOCATION.md §15.2:
   recipient AVAILABLE | OPENED | EXPIRED · sender SENT | OPENED (≥ 1 recipient opened). */

export type ViewOnceStatus = 'AVAILABLE' | 'OPENED' | 'EXPIRED' | 'SENT'

/* Opens survive the bubble being recycled or re-rendered from a stale page: the server is the authority, this only
   stops a second tap from asking again before the next page load says OPENED. */
const openedHere = new Map<string, ViewOnceStatus>()

/** Status this viewer should see for a view-once ref. */
export function viewOnceStatusOf(media: any, mine: boolean): ViewOnceStatus {
  const local = media?.attachmentId ? openedHere.get(String(media.attachmentId)) : undefined
  if (local) return local
  const s = String(media?.viewOnceStatus || '').toUpperCase()
  if (mine) return s === 'OPENED' ? 'OPENED' : 'SENT'
  if (s === 'OPENED' || s === 'EXPIRED') return s
  return 'AVAILABLE'
}

/** Remember a result of opening on this device until the next page load says so too. */
export function markViewOnce(attachmentId: string | null | undefined, s: ViewOnceStatus) {
  if (attachmentId) openedHere.set(String(attachmentId), s)
}
