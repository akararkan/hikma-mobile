/* =========================================================
   Messaging contract — the typed seam between the chat screens
   and whatever implements /api/v1 messaging (HTTP driver, or the
   in-memory mock adapter).

   Domain types mirror the view shapes the adapters in
   services/chat.js produce (msgFrom, convoFrom, memberFrom, …),
   NOT the wire DTOs. Message ids are Snowflake STRINGS — never
   Number them; order with cmpId/maxId from '@/shared/api'.

   The nesting mirrors the implementation exactly:
     api.chat.conversations.* / messages.* / drafts.* /
     scheduled.* / settings.* / members.* / requests.*
   plus the flat presence / typing / unreadCount / searchAll /
   newNonce / stream helpers.
   ========================================================= */

/** Author card as authorFrom() builds it — what <Avatar>/<Verify> consume. */
export interface ChatAuthor {
  id: string
  full: string
  handle: string
  initials: string
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  deleted: boolean
}

export type ChatConversationType = 'DIRECT' | 'GROUP'
export type ChatMemberRole = 'OWNER' | 'ADMIN' | 'MEMBER'
export type ChatMemberStatus = 'ACTIVE' | 'PENDING' | 'RESTRICTED' | 'LEFT' | 'REMOVED' | (string & {})
export type ChatMessageType = 'TEXT' | 'IMAGE' | 'VIDEO' | 'VOICE' | 'FILE' | 'POLL' | 'LOCATION' | 'CONTACT' | 'SYSTEM' | 'POST_SHARE' | (string & {})
export type ChatMediaKind = 'IMAGE' | 'VIDEO' | 'VOICE' | 'FILE'
export type ChatTypingActivity =
  | 'TYPING' | 'RECORDING_VOICE' | 'SENDING_PHOTO' | 'SENDING_VIDEO' | 'SENDING_VOICE' | 'SENDING_FILE' | (string & {})
export type ChatPresenceStatus = 'online' | 'offline' | 'away' | (string & {})
export type ChatRequestStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'BLOCKED' | (string & {})
export type ChatScheduledStatus = 'PENDING' | 'SENT' | 'CANCELLED' | 'FAILED'
export type ChatDeleteScope = 'everyone' | 'me'

/** Spring `Page` normalised by the service: conversations, members, requests. */
export interface ChatListPage<T> {
  items: T[]
  total: number | null
  hasMore: boolean
  page: number
}

/** Cassandra cursor page: messages, newest → older. */
export interface ChatMessagePage {
  items: ChatMessage[]
  nextCursor: string | null
  hasMore: boolean
}

/** MessageMedia → view media (URLs already absolutised). */
export interface ChatMedia {
  kind: ChatMediaKind
  storageKey: string | null
  url: string | null
  thumbnailKey: string | null
  thumbnailUrl: string | null
  mime: string
  bytes: number
  width: number | null
  height: number | null
  durationMs: number | null
  waveform: any
  fileName: string
  altText: string
}

export interface ChatPollOption {
  index: number
  text: string
  voterCount: number
  pct: number
  mine: boolean
}

export interface ChatPoll {
  question: string
  options: ChatPollOption[]
  allowsMultipleAnswers: boolean
  anonymous: boolean
  quiz: boolean
  /** null = not revealed yet (see `revealed`), never "no correct answer". */
  correctOptionIndex: number | null
  explanation: string
  closed: boolean
  totalVoters: number
  myVotes: number[]
  voted: boolean
  revealed: boolean
}

export interface ChatLocation {
  latitude: number
  longitude: number
  name: string
  address: string
  live: boolean
  livePeriodSeconds: number | null
  accuracyMeters?: number | null
  approximate?: boolean
  unverified?: boolean
  /** Live shares: the session handle (a live message carries no coordinates). */
  sessionId?: string | null
  endsAt?: string | null
}

export interface ChatContact {
  phone: string
  firstName: string
  lastName: string
  userId: string | null
  fullName: string
}

export interface ChatReaction {
  emoji: string
  count: number
  reactedByMe: boolean
}

export interface ChatReplyRef {
  messageId: string | null
  senderId: string | null
  type: ChatMessageType
  snippet: string
  deleted: boolean
}

/** MessageResponse → view message. Optimistic rows add their own fields
 *  (`_status`, `_tmp`, …), hence the index signature. */
export interface ChatMessage {
  id: string
  /** Per-conversation number (docs/chat/BRIEF.md §15); null for older messages and one still held by moderation. */
  seq?: number | null
  conversationId: string | null
  senderId: string | null
  sender: ChatAuthor
  type: ChatMessageType
  body: string
  media: ChatMedia[]
  replyToId: string | null
  replyTo: ChatReplyRef | null
  forwardedFrom: any
  mentions: any[]
  reactions: ChatReaction[]
  editedAt: string | null
  deleted: boolean
  deletedBy: string | null
  /** Text moderation v2: limited for the recipient (placeholder + Show). Absent = normal. */
  limited?: boolean
  /** Text moderation v2: `mod.nudgeSent` on the SENDER's own message (one quiet line). */
  hint?: string
  starred: boolean
  systemEvent: any
  /** SYSTEM rows: JSON string {"k":"i18n.key","p":{...}} (see lib/groupText). */
  systemParams?: string | null
  createdAt: string | null
  isSystem: boolean
  time: string
  poll: ChatPoll | null
  location: ChatLocation | null
  contact: ChatContact | null
  [extra: string]: any
}

/** ConversationResponse → view conversation. */
export interface ChatConversation {
  id: string
  type: ChatConversationType
  isGroup: boolean
  title: string
  description: string
  avatarUrl: string | null
  avatarKey: string | null
  ownerId: string | null
  memberCount: number
  lastMessageId: string | null
  lastMessageAt: string | null
  lastMessagePreview: string
  /** Who sent the newest message; null when unknown (older rows, system notes, held messages). */
  lastMessageSenderId?: string | null
  /** The newest message was deleted for everyone. The row still shows it, as deleted. */
  lastMessageDeleted?: boolean
  /** I deleted the newest message for myself: shown as deleted, its text never quoted. */
  lastMessageDeletedForMe?: boolean
  settings: Record<string, any> | null
  disappearingSeconds: number
  slowModeSeconds: number
  myRole: ChatMemberRole | (string & {})
  myStatus: ChatMemberStatus
  lastReadMessageId: string | null
  lastDeliveredMessageId: string | null
  unreadCount: number
  hasUnread: boolean
  markedUnread: boolean
  peerLastReadMessageId: string | null
  peerLastDeliveredMessageId: string | null
  mutedUntil: string | null
  muted: boolean
  pinned: boolean
  archived: boolean
  peer: ChatAuthor | null
  createdAt: string | null
  time: string
  displayTitle: string
  _author: ChatAuthor | null
  [extra: string]: any
}

export interface ChatMember {
  userId: string
  username: string
  handle: string
  fullName: string
  role: ChatMemberRole | (string & {})
  status: ChatMemberStatus
  joinedAt: string | null
  _author: ChatAuthor
}

/** ParticipantSummary → author card (seen-by lists). */
export interface ChatParticipant {
  userId: string
  username: string
  handle: string
  fullName: string
  _author: ChatAuthor
}

export interface ChatMessageRequest {
  id: string
  conversationId: string | null
  requesterId: string | null
  requester: ChatAuthor
  status: ChatRequestStatus
  firstMessageId: string | null
  messageCount: number
  createdAt: string | null
  time: string
}

export interface ChatPresence {
  userId: string
  status: ChatPresenceStatus
  lastSeenEpochMs: number | null
}

/** Chat privacy switches. Absent server row == every switch ON. */
export interface ChatPrivacySettings {
  readReceiptsEnabled: boolean
  lastSeenVisible: boolean
  typingIndicatorsEnabled: boolean
}

export interface ChatScheduledMessage {
  id: string
  conversationId: string | null
  type: ChatMessageType
  body: string
  media: ChatMedia[]
  replyToId: string | null
  scheduledAt: string | null
  status: ChatScheduledStatus
  pending: boolean
  sentMessageId: string | null
  createdAt: string | null
}

export interface ChatDraft {
  conversationId: string | null
  body: string
  media: ChatMedia[]
  replyToId: string | null
  updatedAt: string | null
  empty: boolean
}

export interface ChatInviteLink {
  conversationId: string
  token: string
  expiresAt: string | null
  maxUses: number | null
  useCount: number
}

export interface ChatJoinResult {
  status: 'JOINED' | 'PENDING_APPROVAL' | (string & {})
  /** true when the link needs approval — a success, not an error. */
  pending: boolean
  conversation: ChatConversation | null
}

/* ---------- inputs ---------- */

/** Group creation payload (everything but `title` optional). */
export interface CreateGroupInput {
  title?: string
  description?: string
  memberIds?: string[]
  avatarKey?: string
}

/** Typed send. The payload must match `type` (a `location` on a TEXT is a 400). */
export interface SendMessageInput {
  clientNonce?: string
  type?: ChatMessageType
  body?: string
  replyToId?: string | null
  media?: any[]
  silent?: boolean
  poll?: Record<string, any>
  location?: Record<string, any>
  contact?: Record<string, any>
}

export interface SendFilesInput {
  clientNonce?: string
  body?: string
  /** RN `{ uri, name, type }` parts or fetchable Blobs. */
  files?: any[]
  replyToId?: string | null
  durationMs?: number
  waveform?: string
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  [extra: string]: any
}

export interface ScheduleMessageInput {
  scheduledAt?: string
  clientNonce?: string
  type?: ChatMessageType
  body?: string
  replyToId?: string | null
  media?: any[]
  silent?: boolean
}

export interface SaveDraftInput {
  body?: string
  media?: any[]
  replyToId?: string | null
}

export interface UpdateConversationInput {
  title?: string | null
  description?: string | null
  avatarKey?: string | null
  settings?: Record<string, any> | null
  [extra: string]: any
}

export interface PageOptions { page?: number; size?: number }
export interface RequestListOptions extends PageOptions { status?: ChatRequestStatus }
export interface MessagePageOptions { cursor?: string | null; limit?: number }
export interface MediaListOptions { kind?: string; before?: string; limit?: number }

/* ---------- realtime stream ---------- */

export type ChatStreamEventType =
  | 'message.new' | 'message.edited' | 'message.deleted' | 'message.updated' | 'message.reaction'
  | 'receipt.read' | 'receipt.delivered' | 'typing' | 'presence'
  | 'conversation.updated' | 'member.changed' | 'request.new' | 'poll.updated'

interface StreamBase<T extends string> { type: T }

export interface ChatMessageNewEvent extends StreamBase<'message.new'> { conversationId: string; message: ChatMessage | null }
export interface ChatMessageEditedEvent extends StreamBase<'message.edited'> { conversationId: string; messageId: string | null; body: string; editedAt: string | null }
export interface ChatMessageDeletedEvent extends StreamBase<'message.deleted'> { conversationId: string; messageId: string | null; userId: string | null }
/** Text moderation v2: a message was limited after it was sent. No text rides on it. */
export interface ChatMessageUpdatedEvent extends StreamBase<'message.updated'> { conversationId: string; messageId: string | null; limited: boolean }
export interface ChatMessageReactionEvent extends StreamBase<'message.reaction'> { conversationId: string; messageId: string | null; userId: string; emoji: string; added: boolean }
export interface ChatReceiptReadEvent extends StreamBase<'receipt.read'> { conversationId: string; userId: string; lastReadMessageId: string | null }
export interface ChatReceiptDeliveredEvent extends StreamBase<'receipt.delivered'> { conversationId: string; userId: string; messageId: string | null }
export interface ChatTypingEvent extends StreamBase<'typing'> { conversationId: string; userId: string; isTyping: boolean; activity: ChatTypingActivity | null }
export interface ChatPresenceEvent extends StreamBase<'presence'> { userId: string; presenceStatus: string | null; status: ChatPresenceStatus; lastSeenEpochMs: number | null }
export interface ChatConversationEvent extends StreamBase<'conversation.updated'> { conversationId: string; conversation: ChatConversation | null; memberChange: any }
export interface ChatMemberEvent extends StreamBase<'member.changed'> { conversationId: string; userId: string; memberChange: any; role: string | null }
export interface ChatRequestEvent extends StreamBase<'request.new'> { conversationId: string; request: ChatMessageRequest | null }
export interface ChatPollEvent extends StreamBase<'poll.updated'> { messageId: string | null; poll: ChatPoll | null; conversationId: string | null }

export type ChatStreamEvent =
  | ChatMessageNewEvent | ChatMessageEditedEvent | ChatMessageDeletedEvent | ChatMessageUpdatedEvent | ChatMessageReactionEvent
  | ChatReceiptReadEvent | ChatReceiptDeliveredEvent | ChatTypingEvent | ChatPresenceEvent
  | ChatConversationEvent | ChatMemberEvent | ChatRequestEvent | ChatPollEvent

/** Per-event callbacks (method syntax on purpose: bivariant, so consumers may
 *  declare a looser `(e: any)` parameter). `onConnected` fires on EVERY
 *  (re)connect — the consumer's "reconcile via REST" signal. */
export interface ChatStreamHandlers {
  onConnected?(e: Record<string, any>): void
  onMessage?(e: ChatMessageNewEvent): void
  onEdited?(e: ChatMessageEditedEvent): void
  onDeleted?(e: ChatMessageDeletedEvent): void
  onUpdated?(e: ChatMessageUpdatedEvent): void
  onReaction?(e: ChatMessageReactionEvent): void
  onRead?(e: ChatReceiptReadEvent): void
  onDelivered?(e: ChatReceiptDeliveredEvent): void
  onTyping?(e: ChatTypingEvent): void
  onPresence?(e: ChatPresenceEvent): void
  onConversation?(e: ChatConversationEvent): void
  onMember?(e: ChatMemberEvent): void
  onRequest?(e: ChatRequestEvent): void
  onPoll?(e: ChatPollEvent): void
  /** Optional firehose: every adapted event. */
  onAny?(e: ChatStreamEvent): void
  /** EventSource readyState (0 connecting, 2 closed). */
  onError?(readyState: number): void
}

/* ---------- gateways ---------- */

export interface ChatConversationsGateway {
  list(opts?: PageOptions): Promise<ChatListPage<ChatConversation>>
  archived(opts?: PageOptions): Promise<ChatListPage<ChatConversation>>
  create(body: Record<string, any>): Promise<ChatConversation>
  createDirect(recipientId: string): Promise<ChatConversation>
  createGroup(input?: CreateGroupInput): Promise<ChatConversation>
  get(id: string): Promise<ChatConversation>
  /** null fields are left unchanged. */
  update(id: string, body: UpdateConversationInput): Promise<ChatConversation>
  remove(id: string): Promise<any>
  read(id: string, lastReadMessageId?: string | null): Promise<any>
  /** Personal "mark unread" — no receipt, nothing broadcast. */
  unread(id: string): Promise<any>
  /** `null` = unmute. */
  mute(id: string, mutedUntil?: string | null): Promise<any>
  pin(id: string, pinned?: boolean): Promise<any>
  archive(id: string, archived?: boolean): Promise<any>
  /** 0 turns the timer off; applies to messages sent AFTER the call. */
  disappearing(id: string, seconds: number): Promise<any>
}

export interface ChatMessagesGateway {
  /** Newest → older; pass the previous `nextCursor` to walk back. */
  page(convId: string, opts?: MessagePageOptions): Promise<ChatMessagePage>
  /** Gap-sync after a reconnect: everything ASCENDING after `afterId`. */
  sync(convId: string, afterId?: string | null, limit?: number): Promise<ChatMessage[]>
  /** Catch-up by number (docs/chat/BRIEF.md §15): everything numbered after `seq`; repeat while `hasMore`. */
  afterSeq(convId: string, seq: number, limit?: number): Promise<{ items: ChatMessage[]; upToSeq: number; lastSeq: number; hasMore: boolean }>
  search(convId: string, q: string, limit?: number, opts?: { signal?: AbortSignal }): Promise<ChatMessage[]>
  send(convId: string, input?: SendMessageInput): Promise<ChatMessage>
  sendFiles(convId: string, input?: SendFilesInput): Promise<ChatMessage>
  get(messageId: string): Promise<ChatMessage>
  edit(messageId: string, body: string): Promise<ChatMessage>
  remove(messageId: string, scope?: ChatDeleteScope): Promise<any>
  forward(messageId: string, targetConversationId: string, clientNonce?: string): Promise<ChatMessage>
  delivered(messageId: string): Promise<any>
  react(messageId: string, emoji: string): Promise<ChatReaction[]>
  unreact(messageId: string): Promise<ChatReaction[]>
  reactions(messageId: string): Promise<ChatReaction[]>
  pin(convId: string, messageId: string): Promise<any>
  unpin(convId: string, messageId: string): Promise<any>
  pinned(convId: string): Promise<ChatMessage[]>
  star(messageId: string): Promise<any>
  unstar(messageId: string): Promise<any>
  /** My starred messages across ALL conversations (bare list, not a Page). */
  starred(opts?: PageOptions): Promise<ChatMessage[]>
  /** Empty when I turned read receipts off — a normal answer, not an error. */
  seenBy(messageId: string): Promise<ChatParticipant[]>
  /** Shared-media gallery (one row per message, albums collapsed). */
  media(convId: string, opts?: MediaListOptions): Promise<ChatMessage[]>
  vote(messageId: string, optionIndexes: number | number[]): Promise<ChatPoll | null>
  retractVote(messageId: string): Promise<ChatPoll | null>
  closePoll(messageId: string): Promise<ChatPoll | null>
}

export interface ChatDraftsGateway {
  /** null when there is no draft (the server's 404 is swallowed). */
  get(convId: string): Promise<ChatDraft | null>
  save(convId: string, input?: SaveDraftInput): Promise<ChatDraft | null>
  discard(convId: string): Promise<any>
}

export interface ChatScheduledGateway {
  create(convId: string, input?: ScheduleMessageInput): Promise<ChatScheduledMessage | null>
  list(convId: string): Promise<ChatScheduledMessage[]>
  cancel(scheduledId: string): Promise<any>
}

export interface ChatSettingsGateway {
  get(): Promise<ChatPrivacySettings>
  /** Partial: omitted fields are unchanged. Returns the full state. */
  update(patch?: Partial<ChatPrivacySettings>): Promise<ChatPrivacySettings>
}

export interface ChatMembersGateway {
  list(convId: string, opts?: PageOptions): Promise<ChatListPage<ChatMember>>
  add(convId: string, userIds: string[]): Promise<any>
  remove(convId: string, userId: string): Promise<any>
  setRole(convId: string, userId: string, role: 'ADMIN' | 'MEMBER' | (string & {})): Promise<any>
  restrict(convId: string, userId: string, restricted?: boolean): Promise<any>
  leave(convId: string): Promise<any>
  transferOwner(convId: string, newOwnerId: string): Promise<any>
  createInvite(convId: string, opts?: { expiresInHours?: number | null; maxUses?: number | null }): Promise<ChatInviteLink>
  revokeInvite(convId: string): Promise<any>
  join(token: string): Promise<ChatJoinResult>
}

export interface ChatRequestsGateway {
  list(opts?: RequestListOptions): Promise<ChatListPage<ChatMessageRequest>>
  count(): Promise<number>
  accept(id: string): Promise<any>
  decline(id: string): Promise<any>
  block(id: string): Promise<any>
}

/** The `api.chat` gateway. */
export interface ChatGateway {
  conversations: ChatConversationsGateway
  messages: ChatMessagesGateway
  drafts: ChatDraftsGateway
  scheduled: ChatScheduledGateway
  settings: ChatSettingsGateway
  members: ChatMembersGateway
  requests: ChatRequestsGateway

  /** Batch presence lookup; empty input short-circuits to []. */
  presence(userIds: string | (string | null | undefined)[]): Promise<ChatPresence[]>
  typing(convId: string, isTyping: boolean, activity?: ChatTypingActivity): Promise<any>
  unreadCount(): Promise<number>
  /** Cross-conversation message search. */
  searchAll(q: string, limit?: number, opts?: { signal?: AbortSignal }): Promise<ChatMessage[]>
  /** Idempotency key for a send. */
  newNonce(): string
  /** Open the per-user chat SSE stream. Returns the unsubscribe fn. */
  stream(handlers?: ChatStreamHandlers): () => void
}

declare module '@/shared/api/registry' {
  interface Gateways {
    chat: ChatGateway
  }
}
