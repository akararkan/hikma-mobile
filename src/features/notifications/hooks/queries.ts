/* =========================================================
   Notifications server-state — TanStack Query keys + hooks over
   `api.notifications` / `api.mentions`.

   Keys start with 'notifications' (mentions: 'mentions'), so a
   whole domain invalidates with one prefix.

   The badge is a SERVER counter (`useNotificationUnreadCount`):
   it is set from the count endpoint / the `unread-count` event,
   never summed from rows. Optimistic writes nudge it locally and
   then invalidate it, so a wrong guess self-corrects.

   Return shape = the app's useApiQuery / useApiInfinite shape plus
   `offline` (true while the request is paused for lack of a
   connection). Idempotent writes keep the default networkMode, so
   they pause offline and resume on reconnect with the optimistic
   state still on screen.
   ========================================================= */
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery, type Page } from '@/shared/query/hooks'
import { loadMentionsPage, markNotificationRead, tallyUnread, withRead } from '../services/useCases'
import type { MentionRow, NotificationItem, NotificationListOptions } from '../types'

export type InboxFilters = Omit<NotificationListOptions, 'page' | 'signal'>

export const notificationKeys = {
  all: ['notifications'] as const,
  list: (filters: InboxFilters = {}) => [...notificationKeys.all, 'list', filters] as const,
  lists: () => [...notificationKeys.all, 'list'] as const,
  unreadCount: () => [...notificationKeys.all, 'unread-count'] as const,
  categoryCount: (category: string) => [...notificationKeys.all, 'unread-count', category] as const,
  mentions: () => ['mentions', 'me'] as const,
}

const PAGE_SIZE = 30
const isOffline = (q: { fetchStatus: string }) => q.fetchStatus === 'paused'

/* ---------- reads ---------- */

/** The inbox for one filter set, paged. An empty next page past the 200-row
 *  scan window ends the list (no error). */
export function useNotificationInbox(filters: InboxFilters = {}, opts: { enabled?: boolean } = {}) {
  const r = useApiInfinite<NotificationItem>(
    notificationKeys.list(filters),
    async (cursor, signal) => {
      const page = cursor ? Number(cursor) : 0
      const res = await api.notifications.list({ size: PAGE_SIZE, ...filters, page, signal })
      return { items: res.items, nextCursor: res.hasMore && res.items.length ? String(page + 1) : null }
    },
    opts,
  )
  return { ...r, unreadInView: tallyUnread(r.items), offline: isOffline(r.query) }
}

/** The exact app-wide unread badge (category-less counter). */
export function useNotificationUnreadCount(opts: { enabled?: boolean } = {}) {
  const r = useApiQuery<number>(notificationKeys.unreadCount(), () => api.notifications.unreadCount(), { staleTime: 15_000, ...opts })
  return { ...r, count: r.data ?? 0, offline: isOffline(r.query) }
}

/** Approximate unread count for one category chip. */
export function useCategoryUnreadCount(category: string, opts: { enabled?: boolean } = {}) {
  const r = useApiQuery<number>(notificationKeys.categoryCount(category), () => api.notifications.unreadCount(category), opts)
  return { ...r, count: r.data ?? 0, offline: isOffline(r.query) }
}

/** Everywhere I was mentioned — keyset paged on `mentionedAt`. */
export function useMentions(opts: { limit?: number; enabled?: boolean } = {}) {
  const limit = opts.limit ?? 20
  const r = useApiInfinite<MentionRow>(
    notificationKeys.mentions(),
    cursor => loadMentionsPage(api.mentions, cursor, limit),
    { enabled: opts.enabled },
  )
  return { ...r, offline: isOffline(r.query) }
}

/* ---------- cache helpers ---------- */

type InboxPages = InfiniteData<Page<NotificationItem>>
type Snapshot = [QueryKey, unknown][]

const snapshot = (qc: QueryClient, key: QueryKey): Snapshot => qc.getQueriesData({ queryKey: key }) as Snapshot
const restore = (qc: QueryClient, snap?: Snapshot) => { for (const [k, v] of snap ?? []) qc.setQueryData(k, v) }

function mapInbox(qc: QueryClient, fn: (items: NotificationItem[]) => NotificationItem[]): void {
  qc.setQueriesData<InboxPages>({ queryKey: notificationKeys.lists() }, old =>
    old && { ...old, pages: old.pages.map(p => ({ ...p, items: fn(p.items) })) })
}

/** Apply a stream `notification` frame: upsert by id into the newest page of every cached list. */
export function upsertNotificationInCache(qc: QueryClient, live: NotificationItem): void {
  qc.setQueriesData<InboxPages>({ queryKey: notificationKeys.lists() }, old => {
    if (!old?.pages.length) return old
    const [first, ...rest] = old.pages
    const stripped = [first, ...rest].map(p => ({ ...p, items: p.items.filter(r => r.id !== live.id) }))
    stripped[0] = { ...stripped[0], items: [{ ...live, unread: true }, ...stripped[0].items] }
    return { ...old, pages: stripped }
  })
  void qc.invalidateQueries({ queryKey: notificationKeys.unreadCount() })
}

/* ---------- writes ---------- */

/**
 * Mark one row read, optimistically. A 404 (unknown/foreign id) is treated as
 * success-with-removal: the row is dropped quietly instead of rolled back.
 */
export function useMarkNotificationRead() {
  const qc = useQueryClient()
  return useApiMutation<NotificationItem, string>(
    async row => markNotificationRead(api.notifications, row),
    {
      onMutate: async row => {
        await qc.cancelQueries({ queryKey: notificationKeys.all })
        const snap = [...snapshot(qc, notificationKeys.lists()), ...snapshot(qc, notificationKeys.unreadCount())]
        mapInbox(qc, items => withRead(items, [row.id]))
        if (row.unread) qc.setQueryData<number>(notificationKeys.unreadCount(), n => Math.max(0, (n ?? 0) - 1))
        return { snap }
      },
      onSuccess: (outcome, row) => {
        if (outcome === 'gone') mapInbox(qc, items => items.filter(r => r.id !== row.id))
      },
      onError: (_e, _row, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: notificationKeys.unreadCount() }) },
    },
  )
}

/** "Mark all read": every cached row flips at once; the badge drops to 0. */
export function useMarkAllNotificationsRead() {
  const qc = useQueryClient()
  return useApiMutation<void, unknown>(
    () => api.notifications.markAllRead(),
    {
      onMutate: async () => {
        await qc.cancelQueries({ queryKey: notificationKeys.all })
        const snap = [...snapshot(qc, notificationKeys.lists()), ...snapshot(qc, notificationKeys.unreadCount())]
        mapInbox(qc, items => withRead(items))
        qc.setQueryData<number>(notificationKeys.unreadCount(), 0)
        return { snap }
      },
      onError: (_e, _v, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: notificationKeys.all }) },
    },
  )
}

/** Delete one row. There is no restore endpoint, so there is no Undo — only rollback on failure. */
export function useDeleteNotification() {
  const qc = useQueryClient()
  return useApiMutation<NotificationItem, unknown>(
    row => api.notifications.remove(row.id),
    {
      onMutate: async row => {
        await qc.cancelQueries({ queryKey: notificationKeys.all })
        const snap = [...snapshot(qc, notificationKeys.lists()), ...snapshot(qc, notificationKeys.unreadCount())]
        mapInbox(qc, items => items.filter(r => r.id !== row.id))
        if (row.unread) qc.setQueryData<number>(notificationKeys.unreadCount(), n => Math.max(0, (n ?? 0) - 1))
        return { snap }
      },
      onError: (_e, _row, ctx) => restore(qc, (ctx as { snap: Snapshot } | undefined)?.snap),
      onSettled: () => { void qc.invalidateQueries({ queryKey: notificationKeys.unreadCount() }) },
    },
  )
}
