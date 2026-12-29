/* Share contracts (brief §13.2). The backend contract doc is
   nibras-backend/docs/notifications/NOTIFICATIONS_SHARE_CHAT_CONTRACT.md; field names here follow the brief's examples
   and are aligned in services/shareApi.ts if the contract differs. */
import type { ShareActions, ShareContentType } from '../lib/shareOptions'
import type { Recipient, SendRequest, SendResult } from '../lib/shareSend'
import type { LinkResolution } from '../lib/linkParse'

export interface ShareTarget {
  /** What is being shared. */
  type: Exclude<ShareContentType, 'MESSAGE'>
  id: string
  /** Preview in the sheet header (true shape). */
  previewUri?: string | null
  /** width / height of the preview media, so the thumbnail keeps its real shape. */
  aspectRatio?: number | null
  authorName?: string | null
  caption?: string | null
}

export interface ShareSuggestion {
  recipient: Recipient
  name: string
  avatarUri?: string | null
  /** Group conversation (square avatar). */
  isGroup?: boolean
  /** Will arrive as a message request (the recipient does not follow the sender, §11.2). */
  asRequest?: boolean
}

export interface ShareGateway {
  options(target: ShareTarget, signal?: AbortSignal): Promise<ShareActions>
  suggestions(target: ShareTarget, signal?: AbortSignal, q?: string): Promise<ShareSuggestion[]>
  send(req: SendRequest): Promise<SendResult>
  link(target: ShareTarget): Promise<{ url: string }>
  /** `guest`: no session, so the call is anonymous (public, no Authorization header, no refresh). */
  resolve(token: string, opts?: { guest?: boolean }): Promise<LinkResolution>
  event(name: string, target: ShareTarget, extra?: Record<string, unknown>): void
}
