/* =========================================================
   useInbox(filter) — the v2 inbox for ONE filter chip. Mount it keyed by the filter (the screen does), so a filter change is
   a fresh instance: initial state comes from the offline cache, never from setState inside an effect.

     · cursor pagination (`loadMore`), pull-to-refresh (`refresh`)
     · offline: a failed first fetch with cached rows keeps them and sets `offline`
     · SSE: `notification` only COUNTS toward the "New notifications" pill (never inserts); `read`/`seen`/`deleted` patch rows
     · older server → `unsupported` (the entry screen falls back to the legacy inbox)
   ========================================================= */
import React from 'react'
import { api, errorText, isNetworkError } from '@/shared/api'
import {
  appendPage, markRead, markSeenLocal, notePending, removeIds, type InboxItem,
} from '../lib/inboxModel'
import type { InboxFilter } from '../lib/catalogue'
import { InboxUnsupported, fetchInbox, inbox, readInboxCache, writeInboxCache } from '../services/inboxV2'

export interface InboxState {
  items: InboxItem[]
  loading: boolean
  refreshing: boolean
  loadingMore: boolean
  error: string | null
  offline: boolean
  unsupported: boolean
  hasMore: boolean
  unseen: number
  unread: number
  pendingNew: number
}

export function useInbox(filter: InboxFilter) {
  const cached = React.useMemo(() => readInboxCache(filter), [filter])
  const [items, setItems] = React.useState<InboxItem[]>(cached?.items ?? [])
  const [cursor, setCursor] = React.useState<string | null>(cached?.nextCursor ?? null)
  const [counts, setCounts] = React.useState({ unseen: cached?.unseen ?? 0, unread: cached?.unread ?? 0 })
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [offline, setOffline] = React.useState(false)
  const [unsupported, setUnsupported] = React.useState(false)
  const [pending, setPending] = React.useState<Set<string>>(() => new Set())
  const knownRef = React.useRef<Set<string>>(new Set())
  const busy = React.useRef(false)

  React.useEffect(() => { knownRef.current = new Set(items.map(i => i.id)) }, [items])

  const fetchFirst = React.useCallback(async (signal?: AbortSignal) => {
    try {
      const page = await fetchInbox({ filter, signal })
      setItems(page.items); setCursor(page.nextCursor); setCounts({ unseen: page.unseen, unread: page.unread })
      setPending(new Set()); setError(null); setOffline(false)
      writeInboxCache(filter, page)
    } catch (e) {
      if (signal?.aborted) return
      if (e instanceof InboxUnsupported) { setUnsupported(true); return }
      /* Offline-first: with cached rows on screen a network failure is a label, not an error page. */
      if (isNetworkError(e) && (cached?.items.length ?? 0) > 0) setOffline(true)
      else setError(errorText(e))
    } finally {
      setLoading(false); setRefreshing(false)
    }
  }, [filter, cached])

  React.useEffect(() => {
    const ctl = new AbortController()
    void Promise.resolve().then(() => fetchFirst(ctl.signal))   // a microtask hop: the fetch's setStates are never synchronous in the effect
    return () => ctl.abort()
  }, [fetchFirst])

  /* SSE (contract §2.4). The `notification` frame is NOT a full item: it only feeds the pill; the re-fetch on tap gets the row. */
  React.useEffect(() => api.notifications.subscribe({
    onNotification: (n: any) => setPending(p => notePending(p, String(n?.notificationId ?? n?.id ?? ''), knownRef.current)),
    onRead: (e: any) => setItems(cur => markRead(cur, e?.allRead ? 'all' : new Set<string>((e?.ids ?? []).map(String)))),
    onSeen: (e: any) => setItems(cur => markSeenLocal(cur, new Set<string>((e?.ids ?? []).map(String)))),
    onDeleted: (e: any) => setItems(cur => removeIds(cur, new Set<string>((e?.ids ?? []).map(String)))),
  }), [])

  const refresh = React.useCallback(async () => { setRefreshing(true); await fetchFirst() }, [fetchFirst])

  const loadMore = React.useCallback(async () => {
    if (!cursor || busy.current || loading || refreshing) return
    busy.current = true; setLoadingMore(true)
    try {
      const page = await fetchInbox({ filter, cursor })
      setItems(cur => appendPage(cur, page.items)); setCursor(page.nextCursor)
    } catch { /* the next scroll retries; the rows already on screen stay */ } finally { busy.current = false; setLoadingMore(false) }
  }, [cursor, filter, loading, refreshing])

  /* ---- mutations: optimistic, server-confirmed; the row keeps its section until the next refresh ---- */
  const read = React.useCallback((ids: string[]) => {
    const set = new Set(ids)
    setItems(cur => markRead(cur, set))
    void inbox.markRead(ids).catch(() => { /* the tint is cosmetic; the next refresh reconciles */ })
  }, [])
  const readAll = React.useCallback(async () => {
    setItems(cur => markRead(cur, 'all'))
    await inbox.markAllRead()
  }, [])
  const seen = React.useCallback((ids: string[]) => {
    setItems(cur => markSeenLocal(cur, new Set(ids)))
    void inbox.markSeen(ids)
  }, [])
  /** Delete with rollback: returns false (and restores the row) if the server refuses. */
  const remove = React.useCallback(async (id: string) => {
    const before = items
    setItems(cur => removeIds(cur, new Set([id])))
    try { await inbox.remove(id); return true } catch { setItems(before); return false }
  }, [items])

  const state: InboxState = {
    items, loading, refreshing, loadingMore, error, offline, unsupported, hasMore: !!cursor,
    unseen: counts.unseen, unread: counts.unread, pendingNew: pending.size,
  }
  return { ...state, refresh, loadMore, read, readAll, seen, remove }
}
