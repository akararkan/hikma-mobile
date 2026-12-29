/* =========================================================
   Contracts for the chat v2 surface: attachments, voice, live
   location, link previews, chat preferences, group governance.
   Wire shapes are the backend's own (docs/chat/CHAT_MEDIA_LOCATION.md,
   docs/chat/CHAT_GROUPS.md) — verified against the controllers'
   records, not guessed.
   ========================================================= */

/* ---------- attachments ---------- */

export type AttachmentState = 'UPLOADING' | 'PROCESSING' | 'READY' | 'FAILED' | 'BLOCKED' | 'DELETED'
export type AttachmentKind = 'IMAGE' | 'VIDEO' | 'VOICE' | 'AUDIO_FILE' | 'FILE'

export interface AttachmentView {
  id: string
  conversationId: string
  kind: AttachmentKind
  state: AttachmentState
  fileName: string
  mime?: string | null
  sizeBytes?: number | null
  durationMs?: number | null
  /** base64 of 64 bytes (0..255), VOICE only. */
  waveform?: string | null
  noSound?: boolean | null
  width?: number | null
  height?: number | null
  blurhash?: string | null
  failCode?: string | null
  downloadOnly?: boolean
  createdAt?: string
  readyAt?: string | null
}

export interface UploadDeclaration {
  conversationId: string
  kind: AttachmentKind
  fileName: string
  mime: string
  sizeBytes: number
  durationMs?: number | null
}

export interface UploadTicket {
  attachmentId: string
  sessionId: string
  chunkBytes: number
  totalChunks: number
  expiresAt: string
  /** The SANITIZED name — show this, not the picker's. */
  fileName: string
}

export interface SignedUrl {
  url: string
  expiresAt: string
  downloadOnly: boolean
  fileName?: string
  mime?: string
}

export interface LinkPreview {
  url: string
  title?: string | null
  description?: string | null
  imageUrl?: string | null
  siteName?: string | null
}

/* ---------- location ---------- */

export interface StaticLocationInput {
  clientNonce: string
  latitude: number
  longitude: number
  accuracyMeters?: number | null
  approximate?: boolean
  mocked?: boolean
  name?: string
  address?: string
  caption?: string
}

export interface LiveStartInput {
  latitude: number
  longitude: number
  accuracyMeters?: number | null
  durationSeconds: 900 | 3600 | 28800 | number
  approximate?: boolean
  mocked?: boolean
  caption?: string
}

export interface LivePosition {
  latitude: number
  longitude: number
  accuracyMeters?: number | null
  updatedAt: string
  freshness: 'FRESH' | 'STALE' | 'UNAVAILABLE'
}

export type LiveSessionState = 'ACTIVE' | 'EXPIRED' | 'STOPPED_BY_USER' | 'REVOKED' | 'PERMISSION_LOST' | 'SIGNED_OUT'

export interface LiveLocationView {
  sessionId: string
  messageId: string | number
  conversationId: string
  userId: string
  state: LiveSessionState
  startedAt: string
  endsAt: string
  approximate: boolean
  position?: LivePosition | null
}

export interface LiveUpdateResult {
  accepted: boolean
  reason?: string
  retryAfterSeconds?: number
  endsAt?: string
  poorAccuracy?: boolean
}

/* ---------- chat preferences (GET/PUT /api/v1/chat/settings) ---------- */

export type WhoCanAddMe = 'EVERYONE' | 'FRIENDS' | 'NOBODY'

export interface ChatPrefs {
  readReceiptsEnabled: boolean
  lastSeenVisible: boolean
  typingIndicatorsEnabled: boolean
  whoCanAddMe: WhoCanAddMe
  blurUnknownMedia: boolean
  linkPreviews: boolean
  voiceSpeed: 1 | 1.5 | 2
  autodownload: {
    photos: { wifi: boolean; mobile: boolean }
    voice: { wifi: boolean; mobile: boolean }
    video: { wifi: boolean; mobile: boolean }
    document: { wifi: boolean; mobile: boolean }
  }
}

/* ---------- groups ---------- */

export type Scope = 'ALL_MEMBERS' | 'ADMINS_ONLY'

export interface GroupSettingsBlock {
  announcementMode: boolean
  sendMode?: Scope
  whoCanAddMembers: Scope
  whoCanEditInfo: Scope
  whoCanPin: Scope
  whoCanSendMedia: Scope
  whoCanSendLinks: Scope
  whoCanCreatePolls: Scope
  whoCanShareInvite: Scope
  requireJoinApproval: boolean
  slowModeSeconds: number
  newMemberRestrictMinutes: number
  historyMode: 'OFF' | 'LAST_50' | 'ALL'
  adminsCanPromote: boolean
  disappearingSeconds: number
}

export interface MyGroupPermissions {
  sendMessages: boolean
  sendMedia: boolean
  sendLinks: boolean
  createPolls: boolean
  addMembers: boolean
  editInfo: boolean
  pinMessages: boolean
  createInviteLink: boolean
  resetInviteLink: boolean
  changeSettings: boolean
  deleteAnyMessage: boolean
  banMembers: boolean
  approveJoinRequests: boolean
  mentionEveryone: boolean
  viewAuditLog: boolean
  transferOwnership: boolean
  deleteGroup: boolean
}

export interface GroupSettingsView {
  settings: GroupSettingsBlock
  myPermissions: MyGroupPermissions
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER'
  memberCount: number
  maxMembers: number
  pendingJoinRequests: number
  slowModeChoices: number[]
  disappearingChoices: number[]
}

export interface AddMembersResult {
  added: string[]
  invited: string[]
  confirmationSent: string[]
  alreadyMembers: number
  /** A COUNT on purpose — blocked/banned/unknown people are never named. */
  notAdded: number
  groupFull: boolean
}

export interface InvitePreview {
  conversationId: string
  title: string
  description?: string | null
  avatarKey?: string | null
  memberCount: number
  requiresApproval: boolean
  full: boolean
}

export interface JoinRequestRow { userId: string; username: string; fullName: string; createdAt: string }
export interface InvitationRow {
  conversationId: string
  groupTitle: string
  inviterId: string
  inviterUsername: string
  kind: 'INVITE' | 'REJOIN'
  expiresAt: string
}
export interface BanRow { userId: string; username: string; fullName: string; bannedBy: string; reason?: string | null; createdAt: string }
export interface AuditRow { id: number; actorId: string; action: string; targetId?: string | null; details?: any; createdAt: string }
export interface Counters { unread: number; mentions: number; firstMentionMessageId: string | number | null; lastReadMessageId: string | number }
export interface MessageInfo {
  messageId: string | number
  sentAt: string
  editedAt?: string | null
  audience: number
  seenCount: number
  deliveredCount: number
  listAvailable: boolean
  seenBy: { userId: string; username: string; fullName: string }[]
  forwardCount: number
  forwardedMany: boolean
}
export interface ForwardOutcome { conversationId: string; ok: boolean; message?: any; errorCode?: string | null; error?: string | null }
export interface GroupStrings { language: string; strings: Record<string, string>; needsNativeReview: boolean }
export type GalleryTab = 'media' | 'voice' | 'files' | 'links' | 'locations'
export interface InviteOptions { expiresInHours?: number; maxUses?: number; requiresApproval?: boolean }

/* ---------- BF1 extras (CHAT_MEDIA_LOCATION.md §15, CHAT_GROUPS.md §11) ---------- */

/** POST /chat/attachments/{id}/view-once/open — the URL lives ~60 s; once per recipient. */
export interface ViewOnceOpenResult {
  attachmentId: string
  url: string
  expiresAt: string
  kind: 'IMAGE' | 'VOICE'
  mime?: string | null
  durationMs?: number | null
  waveform?: string | null
  width?: number | null
  height?: number | null
}

export type EventKind = 'EVENT' | 'MEETING_POINT'
export type RsvpResponse = 'GOING' | 'MAYBE' | 'NOT_GOING' | 'CONFIRMED' | 'NONE'

export interface EventPlace {
  latitude: number
  longitude: number
  name?: string | null
  address?: string | null
  approximate?: boolean
}

export interface EventView {
  id: string
  conversationId: string
  messageId?: string | number | null
  creatorId: string
  kind: EventKind
  title: string
  description?: string | null
  startsAt?: string | null
  endsAt?: string | null
  place?: EventPlace | null
  remindMinutesBefore?: number | null
  cancelled: boolean
  ended: boolean
  version: number
  counts: Partial<Record<RsvpResponse, number>>
  myResponse?: RsvpResponse | null
  /** Only in groups of ≤ 50 members — null above (counts only). */
  responses?: Record<string, RsvpResponse> | null
  canEdit: boolean
  createdAt?: string
  updatedAt?: string
}

export interface EventInput {
  kind?: EventKind
  title?: string
  description?: string | null
  startsAt?: string | null
  endsAt?: string | null
  place?: EventPlace | null
  remindMinutesBefore?: number
  version?: number
}

/* ---------- the gateway ---------- */

export interface ChatPlusGateway {
  attachments: {
    declare(body: UploadDeclaration): Promise<UploadTicket>
    complete(id: string): Promise<AttachmentView>
    get(id: string): Promise<AttachmentView>
    retry(id: string): Promise<AttachmentView>
    cancel(id: string): Promise<void>
    url(id: string): Promise<SignedUrl>
    /** Fresh URL for a message's media ref (storage key) — what to call on a 403 from a media URL. */
    urlForKey(conversationId: string, storageKey: string): Promise<SignedUrl>
    heard(id: string): Promise<void>
    /** BF1: open a view-once photo / voice note (410 VIEW_ONCE_ALREADY_OPENED | VIEW_ONCE_EXPIRED, 403 VIEW_ONCE_SENDER). */
    openViewOnce(id: string): Promise<ViewOnceOpenResult>
  }
  extras: {
    /** The caller's private "Saved messages" conversation (created on first call). */
    saved(): Promise<any>
    /** Every chat draft of mine, newest first — for restoring drafts on a second device. */
    drafts(limit?: number): Promise<any[]>
    /** Every still-pending scheduled message of mine, soonest first. */
    scheduled(): Promise<any[]>
  }
  events: {
    list(conversationId: string, opts?: { past?: boolean; limit?: number }): Promise<EventView[]>
    get(conversationId: string, eventId: string): Promise<EventView>
    create(conversationId: string, body: EventInput): Promise<EventView>
    update(conversationId: string, eventId: string, body: EventInput): Promise<EventView>
    cancel(conversationId: string, eventId: string): Promise<void>
    rsvp(conversationId: string, eventId: string, response: RsvpResponse): Promise<EventView>
  }
  locations: {
    sendStatic(conversationId: string, body: StaticLocationInput): Promise<any>
    startLive(conversationId: string, body: LiveStartInput): Promise<LiveLocationView>
    update(sessionId: string, body: { latitude: number; longitude: number; accuracyMeters?: number | null; mocked?: boolean }): Promise<LiveUpdateResult>
    extend(sessionId: string, durationSeconds: number): Promise<LiveLocationView>
    stop(sessionId: string): Promise<void>
    stopAll(): Promise<{ stopped: number }>
    permissionLost(): Promise<{ stopped: number }>
    active(): Promise<LiveLocationView[]>
    get(sessionId: string): Promise<LiveLocationView>
  }
  links: { preview(conversationId: string, url: string): Promise<LinkPreview | null> }
  prefs: {
    get(): Promise<ChatPrefs>
    update(patch: Partial<Omit<ChatPrefs, 'autodownload'>> & { autodownload?: Partial<Record<keyof ChatPrefs['autodownload'], Partial<{ wifi: boolean; mobile: boolean }>>> }): Promise<ChatPrefs>
  }
  groups: {
    settings(conversationId: string): Promise<GroupSettingsView>
    updateSettings(conversationId: string, patch: Partial<GroupSettingsBlock> & { sendMode?: Scope }): Promise<any>
    audit(conversationId: string, opts?: { beforeId?: number; limit?: number }): Promise<AuditRow[]>
    searchMembers(conversationId: string, opts: { q?: string; lang?: string; limit?: number; offset?: number }): Promise<any[]>
    addMembers(conversationId: string, userIds: string[]): Promise<AddMembersResult>
    remove(conversationId: string, userId: string, opts?: { ban?: boolean; reason?: string }): Promise<void>
    leave(conversationId: string, opts?: { quiet?: boolean; successorId?: string }): Promise<any>
    bans(conversationId: string): Promise<BanRow[]>
    unban(conversationId: string, userId: string): Promise<void>
    invitePreview(token: string): Promise<InvitePreview>
    createInviteLink(conversationId: string, opts?: InviteOptions): Promise<any>
    addInviteLink(conversationId: string, opts?: InviteOptions): Promise<any>
    joinRequests(conversationId: string): Promise<JoinRequestRow[]>
    approve(conversationId: string, userId: string): Promise<void>
    decline(conversationId: string, userId: string): Promise<void>
    withdrawRequest(conversationId: string): Promise<void>
    invitations(): Promise<InvitationRow[]>
    acceptInvitation(conversationId: string): Promise<any>
    declineInvitation(conversationId: string): Promise<void>
    notificationPrefs(conversationId: string, body: { mute: '8h' | '1w' | 'always' | 'off'; mentionsOnly: boolean }): Promise<void>
    counters(conversationId: string): Promise<Counters>
    gallery(conversationId: string, tab: GalleryTab, opts?: { cursor?: string | null; limit?: number }): Promise<{ items: any[]; nextCursor: string | null; hasMore: boolean }>
    messageInfo(messageId: string): Promise<MessageInfo>
    pollVoters(messageId: string): Promise<Record<string, { userId: string; username: string; fullName: string }[]>>
    forwardMany(messageId: string, targetConversationIds: string[], clientNonce?: string): Promise<ForwardOutcome[]>
    pin(conversationId: string, messageId: string, expiryHours?: number): Promise<void>
    strings(lang: string): Promise<GroupStrings>
  }
  reports: {
    message(messageId: string, body: { reason: string; details?: string; includeContext?: boolean }): Promise<void>
    conversation(conversationId: string, body: { reason: string; details?: string }): Promise<void>
    member(conversationId: string, userId: string, body: { reason: string; details?: string }): Promise<void>
  }
}

declare module '@/shared/api/registry' {
  interface Gateways {
    chatPlus: ChatPlusGateway
  }
}
