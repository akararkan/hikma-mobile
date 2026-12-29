/* =========================================================
   chatError — the chat surface's error copy.

   `errorText(e)` returns the backend's own message for a known
   envelope, and that is what should be shown whenever it says
   something useful. But chat's 403 family is deliberately
   terse on the wire — `BLOCKED` "never reveals who blocked
   whom", `READ_ONLY` and `ADMINS_ONLY` are one word each — and
   a one-word toast tells the user nothing about what to do.

   So this maps the codes documented in
   chat/api-reference.md to copy that explains the situation
   without leaking anything the envelope withheld, and falls
   through to `errorText` for everything else. That fall-through
   is the important half: it means a code added server-side
   later still shows the server's message rather than a generic
   "something went wrong".
   ========================================================= */
import { codeOf, errorText, cooldownSecondsFrom, isNetworkError, isRateLimited } from '@/shared/api'
import { rejectionText } from './attachmentUpload'

/* The chat catalog, verbatim from the docs, plus the two shared codes that
   land here most often. Anything not listed falls through. */
const COPY: Record<string, string> = {
  /* Privacy-preserving by design: it must not say who blocked whom. */
  BLOCKED: 'You can’t message this account.',
  NOT_A_MEMBER: 'You’re no longer in this conversation.',
  READ_ONLY: 'You’re restricted from posting in this group.',
  ADMINS_ONLY: 'Only admins can do that here.',
  NOT_OWNER: 'Only the owner can do that.',
  REACTIONS_DISABLED: 'Reactions are turned off here.',
  CANNOT_ACT_ON_ADMIN: 'You can’t do that to an admin.',
  REQUEST_LIMIT_REACHED: 'You’ve reached the message limit until they reply.',
  INVITE_INVALID: 'That invite link is no longer valid.',
  CONVERSATION_NOT_FOUND: 'This conversation isn’t available any more.',
  MESSAGE_NOT_FOUND: 'That message is gone.',
  ACCESS_FORBIDDEN: 'You don’t have access to that.',

  /* ---- chat v2: files, voice, location (docs/chat/CHAT_MEDIA_LOCATION.md §6) ---- */
  CHAT_FEATURE_DISABLED: 'This feature isn’t available right now.',
  FILE_TYPE_BLOCKED: 'This file type can’t be sent.',
  FILE_EXECUTABLE: 'This file type can’t be sent.',
  FILE_CONTENT_MISMATCH: 'This file can’t be sent — its contents don’t match its type.',
  FILE_TYPE_UNSUPPORTED: 'This file type can’t be sent.',
  FILE_EMPTY: 'This file is empty.',
  FILE_INFECTED: 'This file can’t be sent.',
  CHAT_FILE_TOO_LARGE: 'This file is too large to send.',
  VIDEO_TOO_LARGE: 'Video is too large. The maximum size is 30 MB.',
  CHAT_QUOTA_EXCEEDED: 'You’ve reached today’s upload limit.',
  CHAT_TOO_MANY_ATTACHMENTS: 'You can send up to 10 attachments at once.',
  CHAT_TOO_MANY_PHOTOS: 'You can send up to 10 photos at once.',
  CHAT_CAPTION_TOO_LONG: 'The caption is too long.',
  CHAT_ATTACHMENT_NOT_READY: 'An attachment isn’t ready to send. Upload it again.',
  CHAT_ATTACHMENT_DELETED: 'File deleted',
  CHAT_ATTACHMENT_UNAVAILABLE: 'This file is no longer available.',
  VOICE_TOO_SHORT: 'Hold the button longer to record.',
  VOICE_TOO_LONG: 'The recording is too long.',
  VOICE_NOT_AUDIO: 'That recording couldn’t be read.',
  VOICE_UNREADABLE: 'That recording couldn’t be read.',
  LOCATION_INVALID_COORDINATES: 'That location isn’t valid.',
  LOCATION_MOCKED: 'A spoofed location can’t be shared.',
  LIVE_LOCATION_NOT_ALLOWED: 'Live location needs an accepted chat.',
  LIVE_LOCATION_GROUP_TOO_LARGE: 'Live location isn’t available in groups this large.',
  LIVE_LOCATION_ALREADY_ACTIVE: 'You’re already sharing your live location here.',
  LIVE_LOCATION_TOO_MANY: 'You’re sharing your live location in too many chats.',
  LIVE_LOCATION_ENDED: 'This live location has ended.',
  LIVE_LOCATION_NOT_FORWARDABLE: 'A live location can’t be forwarded.',

  /* ---- chat v2: groups (docs/chat/CHAT_GROUPS.md §4) ---- */
  ANNOUNCEMENT_MODE: 'Only admins can send messages in this group.',
  MEDIA_ADMINS_ONLY: 'Only admins can send photos, videos, voice messages or files here.',
  LINKS_ADMINS_ONLY: 'Only admins can send links here.',
  POLLS_ADMINS_ONLY: 'Only admins can create polls here.',
  NEWCOMER_LIMIT: 'New members can’t send links or media yet. Try again in a little while.',
  EVERYONE_ADMINS_ONLY: 'Only admins can mention everyone.',
  EDIT_WINDOW_EXPIRED: 'Messages can only be edited for 15 minutes after sending.',
  DELETE_WINDOW_EXPIRED: 'It’s too late to delete this for everyone.',
  PIN_LIMIT: 'You can pin up to 3 messages. Unpin one first.',
  GROUP_FULL: 'This group is full.',
  INVITATION_INVALID: 'This invitation is no longer valid.',
  ANONYMOUS_POLL: 'This poll is anonymous.',
  FORWARD_LIMIT: 'You can forward to at most 5 chats at once.',
}

/**
 * @param e        the caught ApiError
 * @param fallback what the call site was trying to do, e.g. 'Could not send'
 */
export function chatError(e: any, fallback = 'Something went wrong'): string {
  if (!e) return fallback
  /* The server finished with the file and said no (scan, type, length): say why in words. */
  if (e?.name === 'AttachmentRejected') return rejectionText(e)
  /* No send queue exists — nothing retries by itself, so the copy must not
     promise it. A failed send keeps its tap-to-retry affordance instead. */
  if (isNetworkError(e)) return 'You’re offline. Check your connection and try again.'
  if (isRateLimited(e)) {
    const s = cooldownSecondsFrom(e)
    return s > 0 ? `Sending too fast — try again in ${s}s.` : 'Sending too fast — slow down a moment.'
  }
  const mapped = COPY[codeOf(e)]
  if (mapped) return mapped
  /* The server's own message when it has one, the call site's description
     otherwise — never a bare "error". */
  return errorText(e, fallback)
}

/** True when retrying the same call could plausibly work. Drives whether a
 *  failed send keeps its retry affordance or is dropped. */
export function isChatRetryable(e: any): boolean {
  /* A BLOCKED file will be blocked again — only a transient FAILED is worth a retry button. */
  if (e?.name === 'AttachmentRejected') return e.state !== 'BLOCKED'
  if (isNetworkError(e) || isRateLimited(e)) return true
  const code = codeOf(e)
  return !(code in COPY) && (e?.status == null || e.status >= 500)
}
