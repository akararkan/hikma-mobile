/* =========================================================
   Notifications + mentions contracts.

   Shapes mirror notifFrom() / mentionRowFrom() in services/. The
   inbox is bounded by the server's 200-row scan window: deeper
   pages come back EMPTY, so an empty next page means "the end".
   The unread badge is only ever SET from the count endpoint or
   the `unread-count` event, never hand-tallied.
   ========================================================= */

/** Author card as authorFrom() builds it. */
export interface NotificationActor {
  id: string
  full: string
  handle: string
  initials: string
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  deleted?: boolean
}

/** Server-derived category (NotificationCategory.of); unknown kinds fall to SYSTEM. */
export type NotificationCategory =
  | 'MENTIONS' | 'POSTS' | 'QNA' | 'RESEARCH' | 'CHAT' | 'SOCIAL' | 'SYSTEM' | (string & {})

/** notifFrom() → one inbox row. */
export interface NotificationItem {
  id: string
  type: string | null
  /** null for uncategorized kinds — render generic. */
  category: NotificationCategory | null
  title: string
  body: string
  _actor: NotificationActor
  /** "Ali and N others" coalescing count (>= 1). */
  aggregateCount: number
  lastActorId: string | null
  lastActorUsername: string
  resourceId: string | null
  resourceType: string | null
  /** null means "deliberately un-navigable" — never fall back to home. */
  deepLink: string | null
  unread: boolean
  readAt: string | null
  time: string
  /** Raw ISO — used for date grouping in the inbox. */
  createdAt: string
  [extra: string]: any
}

/** A row delivered over SSE: the raw persisted row adapted, forced unread. */
export interface NotificationLiveItem extends NotificationItem {
  coalesced: boolean
  groupKey: string | null
}

export interface NotificationPage {
  items: NotificationItem[]
  /** Approximate by design — counts matches within the 200-row scan window. */
  total: number
  hasMore: boolean
  page: number
}

export interface NotificationListOptions {
  category?: NotificationCategory
  /** One type, or several (repeatable `?type=A&type=B`). */
  type?: string | string[]
  unread?: boolean
  page?: number
  size?: number
  signal?: AbortSignal
}

export interface NotificationPageOptions { page?: number; size?: number; signal?: AbortSignal }

export interface NotificationReadEvent { ids?: string[]; allRead?: boolean; [k: string]: any }
export interface NotificationDeletedEvent { ids?: string[]; allRead?: boolean; deleted?: number; [k: string]: any }

/** Method syntax on purpose (bivariant) so consumers may declare `(e: any)`. */
export interface NotificationStreamHandlers {
  /** Every (re)connect — the "reconcile via REST" signal. */
  onConnected?(e?: Record<string, any>): void
  /** Upsert BY ID and float to the top; never append. */
  onNotification?(n: NotificationLiveItem): void
  onFeedNewPost?(e: { postId: string | null; authorId: string | null }): void
  /** POST_UPDATED / POST_DELETED / POST_RESTORED (post actions): ids only, never text. */
  onPostEvent?(e: { eventType: 'POST_UPDATED' | 'POST_DELETED' | 'POST_RESTORED'; postId: string | null; version?: number | string | null }): void
  /** Authoritative absolute count. */
  onUnreadCount?(count: number): void
  onRead?(e: NotificationReadEvent): void
  onDeleted?(e: NotificationDeletedEvent): void
  /** Read on another device: clear these notifications from the system tray (contract §2.4 `dismiss`). */
  onDismiss?(e: { ids?: string[]; reason?: string }): void
  /** Rows seen on another device. */
  onSeen?(e: { ids?: string[] }): void
}

export interface NotificationsGateway {
  /** Paged inbox, newest first. Filters compose (AND). */
  list(opts?: NotificationListOptions): Promise<NotificationPage>
  /** Shorthand for the unread rows. */
  unreadList(opts?: NotificationPageOptions): Promise<NotificationPage>
  /** Without `category`: the exact O(1) badge counter. With: approximate. */
  unreadCount(category?: NotificationCategory): Promise<number>
  markAllRead(): Promise<any>
  /** 404 = unknown OR someone else's id (owner-scoped). */
  markRead(id: string): Promise<any>
  /** <= 200 distinct ids. Resolves to the number actually updated. */
  markReadBulk(ids: string[]): Promise<number>
  markCategoryRead(category: NotificationCategory): Promise<number>
  /** Owner-scoped; a foreign/unknown id is a silent no-op. */
  remove(id: string): Promise<any>
  /** Purge every already-read row. Resolves to the count. */
  deleteRead(): Promise<number>
  /** Fan-out subscription to the ONE shared stream. Returns unsubscribe. */
  subscribe(handlers?: NotificationStreamHandlers): () => void
  /** v2 — rows NOT yet shown on screen (the tab badge). Falls back to the unread count on older servers. */
  unseenCount?(): Promise<number>
  /** v2 — rows shown on screen for ≥ 1 s. Idempotent, best effort. */
  markSeen?(ids: string[]): Promise<unknown>
  /** v2 — a row was opened (push or inbox): analytics + cross-device dismiss. Best effort. */
  markOpened?(id: string, source?: 'PUSH' | 'INBOX'): Promise<void>
}

/* ---------- mentions ---------- */

export type MentionSourceType =
  | 'POST' | 'COMMENT' | 'RESEARCH' | 'RESEARCH_COMMENT' | 'QUESTION' | 'ANSWER' | (string & {})

/** mentionRowFrom() → one "everywhere I was mentioned" row. */
export interface MentionRow {
  key: string
  sourceType: MentionSourceType
  sourceId: string
  parentId: string | null
  snippet: string
  /** Also the keyset cursor for the next page. */
  mentionedAt: string | null
  createdAt: string | null
  time: string
  deepLink: string | null
  _actor: NotificationActor
}

export interface MentionsGateway {
  /** Ranked, block-aware autocomplete for a partial handle. */
  suggest(q: string, limit?: number): Promise<NotificationActor[]>
  /** Fire-and-forget lock-in signal for a picked candidate. */
  click(query: string | null | undefined, targetUserId: string): Promise<any>
  /** Server-grammar token extraction with offsets (pure analysis). */
  parse(text: string): Promise<any>
  /** My mentions, newest first; pass the last row's `mentionedAt` as `cursor`. */
  me(opts?: { limit?: number; cursor?: string | null; signal?: AbortSignal }): Promise<MentionRow[]>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    notifications: NotificationsGateway
    mentions: MentionsGateway
  }
}
