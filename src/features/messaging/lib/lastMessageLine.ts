/* The chat list always shows a conversation's NEWEST message, even when it was deleted (owner, 2026-12-26: "it must
   show the latest sent chat, even if it is a deleted message"). WhatsApp wording:
     · I deleted it, for everyone or just for me  → "You deleted this message"
     · someone else deleted it (or an admin)       → "This message was deleted"
   The deleted text is never quoted. The server flags both cases (migration 035: lastMessageDeleted,
   lastMessageDeletedForMe); an older server sends neither, so its own placeholder with no known sender reads the
   same way. A real message whose text happens to be "Message deleted" has a sender on a 035 server, so it stays a
   message. */

/** The server's one deleted-message preview (MessageService.DELETED_PREVIEW). */
export const DELETED_PLACEHOLDER = 'Message deleted'

export interface LastMessageRow {
  lastMessageId?: string | null
  lastMessagePreview?: string | null
  lastMessageSenderId?: string | null
  lastMessageDeleted?: boolean
  lastMessageDeletedForMe?: boolean
}

/** The list line for a deleted newest message, or null when the newest message is not deleted. */
export function deletedLastLine(row: LastMessageRow, myId?: string | null): string | null {
  if (!row.lastMessageId) return null
  const deleted = !!row.lastMessageDeletedForMe || !!row.lastMessageDeleted
    || (row.lastMessagePreview === DELETED_PLACEHOLDER && !row.lastMessageSenderId)
  if (!deleted) return null
  const mine = !!myId && !!row.lastMessageSenderId && String(row.lastMessageSenderId) === String(myId)
  return row.lastMessageDeletedForMe || mine ? 'You deleted this message' : 'This message was deleted'
}
