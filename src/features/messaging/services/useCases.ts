/* =========================================================
   Messaging use cases — the thread logic that used to live
   inside useThread / ChatContext, distilled into plain,
   React-free functions. The FIRST parameter is always the gateway
   contract, so the same code runs against the HTTP driver, the
   in-memory mock or a test double.

     sendMessage        optimistic bubble → server echo → reconcile
     retrySend          re-send a failed bubble under a FRESH nonce
     loadHistoryPage    one cursor page, returned oldest → newest
     syncGap            gap-sync after a reconnect from the high-water id
     markConversationRead  debounce-free read marker with the floor rule

   Pure list helpers (mergeMessages, reconcileSent, markSendFailed)
   are exported too, so a hook or reducer can apply the same
   transitions to its own store.

   Ids: message ids are Snowflake STRINGS — compare with cmpId/gtId,
   never with numeric operators. Optimistic rows carry a `t<seq>` id
   (isTmpId) which sorts after every real id.
   ========================================================= */
import { cmpId, gtId, isTmpId, maxId, newTmpId } from '@/shared/api/ids.js'
import type {
  ChatAuthor, ChatConversation, ChatGateway, ChatMessage, ChatMessageType, SendMessageInput,
} from '../types'

/** What the composer hands over. `body`/`type` default to TEXT. */
export interface SendDraft {
  type?: ChatMessageType
  body?: string
  replyToId?: string | null
  media?: any[]
  silent?: boolean
  poll?: Record<string, any>
  location?: Record<string, any>
  contact?: Record<string, any>
}

/** An optimistic bubble: a ChatMessage plus its send bookkeeping. */
export type PendingMessage = ChatMessage & {
  clientNonce: string
  pending: true
  failed?: boolean
  _error?: unknown
}

export interface SendHooks {
  /** The signed-in user's id — the optimistic bubble's sender. */
  senderId: string
  /** Optional author card for the optimistic bubble. */
  sender?: ChatAuthor
  /** Supplies "now" for the optimistic timestamp (tests). */
  now?: () => Date
  /** The optimistic row exists — paint it. */
  onOptimistic?(row: PendingMessage): void
  /** The server answered — swap the temp row for the real one. */
  onSettled?(tmpId: string, real: ChatMessage): void
  /** The send failed — keep the row, flag it, offer retry. */
  onFailed?(tmpId: string, error: unknown): void
}

const EMPTY_AUTHOR: ChatAuthor = {
  id: '', full: '', handle: '', initials: '··', avc: '', profileImage: null, verified: false, role: 'MEMBER', deleted: false,
}

/** Build the not-yet-sent row the thread paints immediately. */
export function createOptimisticMessage(
  convId: string,
  senderId: string,
  draft: SendDraft,
  clientNonce: string,
  opts: { sender?: ChatAuthor; at?: Date } = {},
): PendingMessage {
  const createdAt = (opts.at ?? new Date()).toISOString()
  return {
    id: newTmpId(),
    conversationId: convId,
    senderId,
    sender: opts.sender ?? { ...EMPTY_AUTHOR, id: senderId },
    type: draft.type || 'TEXT',
    body: draft.body || '',
    media: [],
    replyToId: draft.replyToId ?? null,
    replyTo: null,
    forwardedFrom: null,
    mentions: [],
    reactions: [],
    editedAt: null,
    deleted: false,
    deletedBy: null,
    starred: false,
    systemEvent: null,
    createdAt,
    isSystem: false,
    time: '',
    poll: (draft.poll as ChatMessage['poll']) ?? null,
    location: (draft.location as ChatMessage['location']) ?? null,
    contact: (draft.contact as ChatMessage['contact']) ?? null,
    clientNonce,
    pending: true,
  }
}

/** Wire payload for a draft. Typed payloads ride only under their own `type`. */
export function toSendInput(draft: SendDraft, clientNonce: string): SendMessageInput {
  const type = draft.type || 'TEXT'
  return {
    clientNonce,
    type,
    body: draft.body,
    replyToId: draft.replyToId ?? undefined,
    media: draft.media,
    silent: draft.silent,
    poll: type === 'POLL' ? draft.poll : undefined,
    location: type === 'LOCATION' ? draft.location : undefined,
    contact: type === 'CONTACT' ? draft.contact : undefined,
  }
}

/**
 * Send with an optimistic bubble. The temp id is reconciled against the
 * server's row (`onSettled`) or flagged failed (`onFailed`, then rethrown so
 * the caller can toast). The nonce makes the send idempotent AND lets the
 * stream echo be matched to the bubble.
 */
export async function sendMessage(
  gw: ChatGateway,
  convId: string,
  draft: SendDraft,
  hooks: SendHooks,
): Promise<ChatMessage> {
  const clientNonce = gw.newNonce()
  const row = createOptimisticMessage(convId, hooks.senderId, draft, clientNonce, { sender: hooks.sender, at: hooks.now?.() })
  hooks.onOptimistic?.(row)
  try {
    const real = await gw.messages.send(convId, toSendInput(draft, clientNonce))
    hooks.onSettled?.(row.id, real)
    return real
  } catch (e) {
    hooks.onFailed?.(row.id, e)
    throw e
  }
}

/** Re-send a failed bubble. A FRESH nonce is mandatory: the old one would be
 *  treated as a duplicate and answered with a message that was never stored. */
export function retrySend(
  gw: ChatGateway,
  convId: string,
  failed: Pick<PendingMessage, 'type' | 'body' | 'replyToId' | 'poll' | 'location' | 'contact'>,
  hooks: SendHooks,
): Promise<ChatMessage> {
  return sendMessage(gw, convId, {
    type: failed.type,
    body: failed.body,
    replyToId: failed.replyToId,
    poll: failed.poll as any,
    location: failed.location as any,
    contact: failed.contact as any,
  }, hooks)
}

/* ---------- pure list transitions ---------- */

/** Union by id, ascending by id (temp rows last). Incoming rows win. */
export function mergeMessages(rows: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const m of rows) byId.set(String(m.id), m)
  for (const m of incoming) byId.set(String(m.id), { ...byId.get(String(m.id)), ...m })
  return [...byId.values()].sort((a, b) => cmpId(a.id, b.id))
}

/** Replace the temp row by the server row (dropping any stream echo of it). */
export function reconcileSent(rows: ChatMessage[], tmpId: string, real: ChatMessage): ChatMessage[] {
  return mergeMessages(rows.filter(m => String(m.id) !== String(tmpId)), [real])
}

/** Flag a temp row failed, keeping it in place for tap-to-retry. */
export function markSendFailed(rows: ChatMessage[], tmpId: string, error: unknown): ChatMessage[] {
  return rows.map(m => (String(m.id) === String(tmpId) ? { ...m, failed: true, _error: error } : m))
}

/** The newest REAL id in a list — the gap-sync / read-marker high-water mark. */
export function highWaterOf(rows: ChatMessage[]): string | null {
  let hw: string | null = null
  for (const m of rows) if (!isTmpId(m.id)) hw = maxId(hw, m.id)
  return hw
}

/* ---------- history + sync ---------- */

export interface HistoryPage {
  /** OLDEST → newest, ready for mergeMessages. */
  items: ChatMessage[]
  /** Pass back to load the next-older page; null at the start of history. */
  nextCursor: string | null
  hasMore: boolean
}

/** One cursor page of history. The wire is newest → older; callers want to
 *  append to an ascending list, so the page is flipped here once. */
export async function loadHistoryPage(
  gw: ChatGateway,
  convId: string,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<HistoryPage> {
  const page = await gw.messages.page(convId, { cursor: opts.cursor ?? undefined, limit: opts.limit ?? 40 })
  return { items: page.items.slice().reverse(), nextCursor: page.nextCursor, hasMore: page.hasMore }
}

/** Gap-sync after a reconnect: fetch everything after our high-water id and
 *  fold it into the list. With nothing real on screen yet it loads page one. */
export async function syncGap(gw: ChatGateway, convId: string, rows: ChatMessage[]): Promise<ChatMessage[]> {
  const hw = highWaterOf(rows)
  const fresh = hw ? await gw.messages.sync(convId, hw) : (await loadHistoryPage(gw, convId)).items
  return mergeMessages(rows, fresh)
}

/* ---------- read marker ---------- */

/**
 * Mark a thread read up to `newestId`. Skips (returns null) when the id is a
 * temp row, is not newer than the floor (`max(sentFloor, lastReadMessageId)`)
 * or the thread is empty — `lastReadMessageId` is REQUIRED on the wire, so a
 * call without one would be a guaranteed 400. Failures are swallowed on
 * purpose: the unread badge re-seeds on the next reconnect.
 */
export async function markConversationRead(
  gw: ChatGateway,
  conv: Pick<ChatConversation, 'id' | 'lastReadMessageId' | 'lastMessageId'>,
  newestId?: string | null,
  sentFloor?: string | null,
): Promise<string | null> {
  const target = newestId ?? conv.lastMessageId ?? null
  if (!target || isTmpId(target)) return null
  const floor = maxId(sentFloor ?? null, conv.lastReadMessageId ?? null)
  if (floor && !gtId(target, floor)) return null
  try {
    await gw.conversations.read(conv.id, target)
    return target
  } catch {
    return null
  }
}
