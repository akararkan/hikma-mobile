/* =========================================================
   Messaging server-state — TanStack Query keys + hooks over the
   chat gateway (`api.chat`, typed by ChatGateway).

   Keys all start with 'chat', so one invalidation can sweep a
   domain:  qc.invalidateQueries({ queryKey: chatKeys.all }).

   Return shape = the app's useApiQuery / useApiInfinite shape
   (data/items · loading · refreshing · error · refresh …) plus
   `offline`: true while the request is paused for lack of a
   connection (the client uses networkMode 'online', so a paused
   fetch is how "no network" shows up). With cached data the
   screen keeps rendering it; without any it shows the offline
   state instead of an endless skeleton.

   Writes:
   · send — OPTIMISTIC. A `t<seq>` temp row is put at the head of
     the newest page, rolled back on failure (networkMode 'always'
     so an offline send FAILS FAST into a retryable bubble — there
     is no send queue and the copy must not promise one) and
     replaced by the server row on success.
   · read / react / star / pin — optimistic with snapshot rollback;
     idempotent, so they pause offline and resume on reconnect.
   ========================================================= */
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery, type Page } from '@/shared/query/hooks'
import {
  createOptimisticMessage, markConversationRead, reconcileSent, toSendInput, type PendingMessage, type SendDraft,
} from '../services/useCases'
import type { ChatConversation, ChatMessage, ChatMessageRequest, ChatMember } from '../types'

/* ---------- keys ---------- */

export const chatKeys = {
  all: ['chat'] as const,
  conversations: () => [...chatKeys.all, 'conversations'] as const,
  inbox: () => [...chatKeys.conversations(), 'inbox'] as const,
  archived: () => [...chatKeys.conversations(), 'archived'] as const,
  conversation: (id: string) => [...chatKeys.conversations(), 'detail', id] as const,
  messagesAll: () => [...chatKeys.all, 'messages'] as const,
  messages: (convId: string) => [...chatKeys.messagesAll(), convId] as const,
  pinned: (convId: string) => [...chatKeys.all, 'pinned', convId] as const,
  starred: () => [...chatKeys.all, 'starred'] as const,
  members: (convId: string) => [...chatKeys.all, 'members', convId] as const,
  scheduled: (convId: string) => [...chatKeys.all, 'scheduled', convId] as const,
  requests: () => [...chatKeys.all, 'requests'] as const,
  requestCount: () => [...chatKeys.all, 'requestCount'] as const,
  unread: () => [...chatKeys.all, 'unread'] as const,
  settings: () => [...chatKeys.all, 'settings'] as const,
  search: (q: string) => [...chatKeys.all, 'search', q] as const,
}

const PAGE_SIZE = 30

/** True while a query is waiting for connectivity (see the header). */
const isOffline = (q: { fetchStatus: string }) => q.fetchStatus === 'paused'

/* ---------- reads ---------- */

/** Spring page/size → the cursor interface of useApiInfinite (cursor = page index). */
const pageCursor = <T,>(fn: (page: number) => Promise<{ items: T[]; hasMore: boolean }>) =>
  async (cursor: string | null): Promise<Page<T>> => {
    const page = cursor ? Number(cursor) : 0
    const res = await fn(page)
    return { items: res.items, nextCursor: res.hasMore ? String(page + 1) : null }
  }

export function useChatInbox(opts: { enabled?: boolean } = {}) {
  const r = useApiInfinite<ChatConversation>(
    chatKeys.inbox(),
    pageCursor(page => api.chat.conversations.list({ page, size: PAGE_SIZE })),
    opts,
  )
  return { ...r, offline: isOffline(r.query) }
}

export function useArchivedConversations(opts: { enabled?: boolean } = {}) {
  const r = useApiInfinite<ChatConversation>(
    chatKeys.archived(),
    pageCursor(page => api.chat.conversations.archived({ page, size: PAGE_SIZE })),
    opts,
  )
  return { ...r, offline: isOffline(r.query) }
}

export function useConversation(id: string | null | undefined) {
  const r = useApiQuery<ChatConversation>(chatKeys.conversation(id ?? ''), () => api.chat.conversations.get(id!), { enabled: !!id })
  return { ...r, offline: isOffline(r.query) }
}

/** Message history, newest page first; each page is newest → older. */
export function useMessages(convId: string | null | undefined, opts: { limit?: number; enabled?: boolean } = {}) {
  const r = useApiInfinite<ChatMessage>(
    chatKeys.messages(convId ?? ''),
    async cursor => {
      const page = await api.chat.messages.page(convId!, { cursor, limit: opts.limit ?? 40 })
      return { items: page.items, nextCursor: page.hasMore ? page.nextCursor : null }
    },
    { enabled: !!convId && opts.enabled !== false },
  )
  return { ...r, offline: isOffline(r.query) }
}

/** The inbox badge. An exact server counter — never hand-tallied from rows. */
export function useChatUnreadCount(opts: { enabled?: boolean } = {}) {
  const r = useApiQuery<number>(chatKeys.unread(), () => api.chat.unreadCount(), { staleTime: 15_000, ...opts })
  return { ...r, count: r.data ?? 0, offline: isOffline(r.query) }
}

export function useMessageRequests(status: ChatMessageRequest['status'] = 'PENDING') {
  const r = useApiInfinite<ChatMessageRequest>(
    [...chatKeys.requests(), status],
    pageCursor(page => api.chat.requests.list({ status, page, size: 20 })),
  )
  return { ...r, offline: isOffline(r.query) }
}

export function useMessageRequestCount() {
  const r = useApiQuery<number>(chatKeys.requestCount(), () => api.chat.requests.count())
  return { ...r, count: r.data ?? 0, offline: isOffline(r.query) }
}

export function useChatPrivacySettings() {
  const r = useApiQuery(chatKeys.settings(), () => api.chat.settings.get(), { staleTime: 5 * 60_000 })
  return { ...r, offline: isOffline(r.query) }
}

export function useConversationMembers(convId: string | null | undefined, size = 256) {
  const r = useApiInfinite<ChatMember>(
    chatKeys.members(convId ?? ''),
    pageCursor(page => api.chat.members.list(convId!, { page, size })),
    { enabled: !!convId },
  )
  return { ...r, offline: isOffline(r.query) }
}

export function useStarredMessages() {
  const r = useApiQuery<ChatMessage[]>(chatKeys.starred(), () => api.chat.messages.starred({ page: 0, size: PAGE_SIZE }))
  return { ...r, offline: isOffline(r.query) }
}

/* ---------- cache helpers ---------- */

type MessagePages = InfiniteData<Page<ChatMessage>>
type ConvPages = InfiniteData<Page<ChatConversation>>

/** Map every cached message across every thread. */
function patchMessages(qc: QueryClient, fn: (m: ChatMessage) => ChatMessage, only?: string): void {
  qc.setQueriesData<MessagePages>({ queryKey: only ? chatKeys.messages(only) : chatKeys.messagesAll() }, old =>
    old && { ...old, pages: old.pages.map(p => ({ ...p, items: p.items.map(fn) })) })
}

/** Map every cached inbox/archive row (and the detail queries). */
function patchConversations(qc: QueryClient, id: string, fn: (c: ChatConversation) => ChatConversation): void {
  qc.setQueriesData<ConvPages>({ queryKey: chatKeys.conversations() }, old => {
    if (!old || !('pages' in old)) return old
    return { ...old, pages: old.pages.map(p => ({ ...p, items: p.items.map(c => (c.id === id ? fn(c) : c)) })) }
  })
  qc.setQueryData<ChatConversation>(chatKeys.conversation(id), old => (old ? fn(old) : old))
}

type Snapshot = [QueryKey, unknown][]
const snapshot = (qc: QueryClient, key: QueryKey): Snapshot => qc.getQueriesData({ queryKey: key }) as Snapshot
const restore = (qc: QueryClient, snap?: Snapshot) => { for (const [k, v] of snap ?? []) qc.setQueryData(k, v) }

/* ---------- writes ---------- */

export interface SendVars { draft: SendDraft; clientNonce?: string }
interface SendCtx { snap: Snapshot; tmpId: string }

/**
 * Send a message into one thread, optimistically. `run({ draft })` resolves the
 * server row; on failure the temp row is rolled back and the error rethrown
 * (the screen decides whether to keep a "failed" bubble from the draft).
 */
export function useSendMessage(convId: string, me: { id: string; sender?: ChatMessage['sender'] }) {
  const qc = useQueryClient()
  const m = useApiMutation<Required<SendVars>, ChatMessage>(
    ({ draft, clientNonce }) => api.chat.messages.send(convId, toSendInput(draft, clientNonce)),
    {
      /* Fail fast offline: a failed bubble with retry beats an invisible queue. */
      networkMode: 'always',
      onMutate: async ({ draft, clientNonce }): Promise<SendCtx> => {
        await qc.cancelQueries({ queryKey: chatKeys.messages(convId) })
        const snap = snapshot(qc, chatKeys.messages(convId))
        const row: PendingMessage = createOptimisticMessage(convId, me.id, draft, clientNonce, { sender: me.sender })
        qc.setQueriesData<MessagePages>({ queryKey: chatKeys.messages(convId) }, old => {
          if (!old?.pages.length) return old
          const [first, ...rest] = old.pages
          return { ...old, pages: [{ ...first, items: [row, ...first.items] }, ...rest] }
        })
        return { snap, tmpId: String(row.id) }
      },
      onError: (_e, _v, ctx) => restore(qc, (ctx as SendCtx | undefined)?.snap),
      onSuccess: (real, _v, ctx) => {
        const tmpId = (ctx as SendCtx | undefined)?.tmpId
        if (!tmpId) return
        qc.setQueriesData<MessagePages>({ queryKey: chatKeys.messages(convId) }, old => {
          if (!old?.pages.length) return old
          const [first, ...rest] = old.pages
          // newest → older; reconcileSent works ascending, so flip around it.
          const items = reconcileSent(first.items.slice().reverse(), tmpId, real).reverse()
          return { ...old, pages: [{ ...first, items }, ...rest] }
        })
      },
      onSettled: () => { void qc.invalidateQueries({ queryKey: chatKeys.conversations() }) },
    },
  )
  /* The nonce is minted here so the optimistic row and the wire request share it. */
  return { ...m, run: (v: SendVars) => m.run({ ...v, clientNonce: v.clientNonce ?? api.chat.newNonce() }) }
}

/** Mark a thread read: the row's unread count drops at once, rolled back on failure. */
export function useMarkConversationRead() {
  const qc = useQueryClient()
  return useApiMutation<{ conversation: Pick<ChatConversation, 'id' | 'lastReadMessageId' | 'lastMessageId' | 'unreadCount'>; newestId?: string | null }, string | null>(
    ({ conversation, newestId }) => markConversationRead(api.chat, conversation, newestId),
    {
      onMutate: async ({ conversation }) => {
        await qc.cancelQueries({ queryKey: chatKeys.conversations() })
        const snap = snapshot(qc, chatKeys.conversations())
        const unreadSnap = snapshot(qc, chatKeys.unread())
        patchConversations(qc, conversation.id, c => ({ ...c, unreadCount: 0, hasUnread: false, markedUnread: false }))
        const dec = conversation.unreadCount || 0
        if (dec) qc.setQueryData<number>(chatKeys.unread(), n => Math.max(0, (n ?? 0) - dec))
        return { snap: [...snap, ...unreadSnap] }
      },
      onError: (_e, _v, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: chatKeys.unread() }) },
    },
  )
}

/** Toggle my reaction on a message (`emoji: null` removes it). */
export function useReactToMessage() {
  const qc = useQueryClient()
  return useApiMutation<{ messageId: string; emoji: string | null }, unknown>(
    ({ messageId, emoji }) => (emoji ? api.chat.messages.react(messageId, emoji) : api.chat.messages.unreact(messageId)),
    {
      onMutate: async ({ messageId, emoji }) => {
        await qc.cancelQueries({ queryKey: chatKeys.messagesAll() })
        const snap = snapshot(qc, chatKeys.messagesAll())
        patchMessages(qc, m => {
          if (String(m.id) !== String(messageId)) return m
          const without = m.reactions.map(r => (r.reactedByMe ? { ...r, count: r.count - 1, reactedByMe: false } : r)).filter(r => r.count > 0)
          if (!emoji) return { ...m, reactions: without }
          const hit = without.find(r => r.emoji === emoji)
          return { ...m, reactions: hit ? without.map(r => (r === hit ? { ...r, count: r.count + 1, reactedByMe: true } : r)) : [...without, { emoji, count: 1, reactedByMe: true }] }
        })
        return { snap }
      },
      onError: (_e, _v, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
    },
  )
}

/** Star / unstar a message (private bookmark). */
export function useToggleStar() {
  const qc = useQueryClient()
  return useApiMutation<{ messageId: string; starred: boolean }, unknown>(
    ({ messageId, starred }) => (starred ? api.chat.messages.star(messageId) : api.chat.messages.unstar(messageId)),
    {
      onMutate: async ({ messageId, starred }) => {
        await qc.cancelQueries({ queryKey: chatKeys.messagesAll() })
        const snap = snapshot(qc, chatKeys.messagesAll())
        patchMessages(qc, m => (String(m.id) === String(messageId) ? { ...m, starred } : m))
        return { snap }
      },
      onError: (_e, _v, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: chatKeys.starred() }) },
    },
  )
}

/** Pin / unpin a conversation in my inbox. */
export function usePinConversation() {
  const qc = useQueryClient()
  return useApiMutation<{ id: string; pinned: boolean }, unknown>(
    ({ id, pinned }) => api.chat.conversations.pin(id, pinned),
    {
      onMutate: async ({ id, pinned }) => {
        await qc.cancelQueries({ queryKey: chatKeys.conversations() })
        const snap = snapshot(qc, chatKeys.conversations())
        patchConversations(qc, id, c => ({ ...c, pinned }))
        return { snap }
      },
      onError: (_e, _v, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: chatKeys.inbox() }) },
    },
  )
}

/** Apply a stream event's message to the cache (the open thread's echo). */
export function upsertMessageInCache(qc: QueryClient, convId: string, message: ChatMessage): void {
  qc.setQueriesData<MessagePages>({ queryKey: chatKeys.messages(convId) }, old => {
    if (!old?.pages.length) return old
    const exists = old.pages.some(p => p.items.some(m => String(m.id) === String(message.id)))
    if (exists) return { ...old, pages: old.pages.map(p => ({ ...p, items: p.items.map(m => (String(m.id) === String(message.id) ? { ...m, ...message } : m)) })) }
    const [first, ...rest] = old.pages
    return { ...old, pages: [{ ...first, items: [message, ...first.items] }, ...rest] }
  })
}
