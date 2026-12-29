/* =========================================================
   Message status derived from CURSORS (brief §16.3) — never stored per
   message. A message of mine is:

     failed     the send failed (kept in place, retry / delete)
     sending    still a client id (no server sequence yet)
     read       the peer's READ cursor has reached it
     delivered  the peer's DELIVERED cursor has reached it
     sent       stored on the server

   Cursors are server message ids / sequence numbers (monotonic per
   conversation), compared as numbers when both are numeric and as
   (length, text) otherwise so a mixed id space never throws.
   If I turned read receipts off, the peer's read state is hidden from me
   too (§16.3), so `read` degrades to `delivered`.
   ========================================================= */

export type MessageStatus = 'failed' | 'sending' | 'sent' | 'delivered' | 'read'

export type StatusInput = {
  id: string | number
  /** `true` while the message exists only on this device (optimistic). */
  pending?: boolean
  failed?: boolean
}

export type Cursors = {
  /** Highest message id the peer has READ (null = none / unknown). */
  peerRead: string | number | null | undefined
  /** Highest message id delivered to the peer's device. */
  peerDelivered: string | number | null | undefined
  /** Read receipts switched off by me: do not reveal the peer's read state. */
  readReceiptsOff?: boolean
}

/** a >= b over message ids. Numeric when both parse, otherwise length-then-lexicographic. */
export function idAtLeast(a: string | number, b: string | number): boolean {
  const na = Number(a), nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') return na >= nb
  const sa = String(a), sb = String(b)
  if (sa.length !== sb.length) return sa.length > sb.length
  return sa >= sb
}

export function deriveStatus(m: StatusInput, c: Cursors): MessageStatus {
  if (m.failed) return 'failed'
  if (m.pending) return 'sending'
  const has = (cur: Cursors['peerRead']) => cur !== null && cur !== undefined && cur !== '' && idAtLeast(cur, m.id)
  if (!c.readReceiptsOff && has(c.peerRead)) return 'read'
  if (has(c.peerRead) || has(c.peerDelivered)) return 'delivered'
  return 'sent'
}

/** Group chats: "Seen by" summary on my LAST message — how many members' read cursors passed it. */
export function seenByCount(messageId: string | number, memberReadCursors: readonly (string | number | null | undefined)[]): number {
  let n = 0
  for (const cur of memberReadCursors) if (cur !== null && cur !== undefined && cur !== '' && idAtLeast(cur, messageId)) n++
  return n
}
