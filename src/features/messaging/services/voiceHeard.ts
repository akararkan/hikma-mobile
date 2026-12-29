/* =========================================================
   The voice "heard" receipt (backend CHAT_MEDIA_LOCATION.md
   §4.4 / §15.1). A RECEIVED voice note whose media ref carries
   an `attachmentId` reports its first listen once; the server
   only tells the sender when both people's read-receipt
   settings allow it, so the client never has to decide that.
   Legacy notes (no attachmentId) simply send nothing.
   ========================================================= */
import { api } from '@/shared/api'

/** message id → attachment id, registered by the received bubbles currently on screen. */
const targets = new Map<string, string>()
/** Sent this session — the played set already stops repeats across launches. */
const sent = new Set<string>()

export function registerHeardTarget(messageId: string, attachmentId: string | null | undefined) {
  if (!attachmentId) return
  targets.set(String(messageId), String(attachmentId))
}

/** Called on the FIRST listen of a note (the moment it joins the played set). Fire-and-forget; never throws. */
export function reportHeard(messageId: string) {
  const attachmentId = targets.get(String(messageId))
  if (!attachmentId || sent.has(attachmentId)) return
  sent.add(attachmentId)
  void api.chatPlus.attachments.heard(attachmentId)
}
