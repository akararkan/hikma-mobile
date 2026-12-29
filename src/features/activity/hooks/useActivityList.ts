/* =========================================================
   Your activity v2: list state for one category (brief §15).

     idle → loading → ready | empty | error
     ready → refreshing | loadingMore | loading (filters changed)
     refreshing / loadingMore → ready | error-soft

   - Every page goes through `mergePage` (Appendix A): no duplicates,
     newest copy wins, and a row removed this session never comes back.
   - A filter change aborts the request in flight; a late answer for
     old filters is dropped (request token).
   - INVALID_CURSOR drops the cursor and reloads page 1 once.
   - The first page of the default view is kept in the private local
     cache (≤ 50 rows), so the screen opens with content at once and
     offline still shows something. The cache is wiped on sign-out.
   ========================================================= */
import React from 'react'
import { isNetworkError, isNotFound, isRateLimited } from '@/shared/api'
import { localCache } from '@/shared/storage'
import { on, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents.js'
import { getOsA11y } from '@/shared/theme/osA11y'
import { mergePage } from '../lib/activityDays'
import { createRemovalQueue, type RemovalQueue } from '../lib/removalQueue'
import { activityV2, type ActivityCategory, type ActivityEntry, type ActivitySummary } from '../services/v2'

export type ListStatus = 'idle' | 'loading' | 'ready' | 'refreshing' | 'loadingMore' | 'empty' | 'error' | 'error-soft'
/** What the list asks the server for. `from` is inclusive and `to` exclusive (ISO instants, made from the user's
 *  own calendar days by the screen). `relevant` = "Most engaged" (reels and posts only). */
export interface ActivityFilters { type: string | null; from: string | null; to: string | null; sort: 'desc' | 'asc' | 'relevant' }
export const DEFAULT_FILTERS: ActivityFilters = { type: null, from: null, to: null, sort: 'desc' }
export const filtersActive = (f: ActivityFilters) => f.type != null || f.from != null || f.to != null || f.sort !== 'desc'

const CACHE_ROWS = 50
const CACHE_TTL = 7 * 24 * 3600 * 1000
const cacheKey = (category: ActivityCategory) => `activity.v2.page1.${category}`
export const SUMMARY_KEY = 'activity.v2.summary'

/** Decision 14: 6 s to undo, 10 s while a screen reader is on (the snackbar shows for the same time). */
export const undoWindowMs = () => (getOsA11y().screenReader ? 10_000 : 6_000)

/* ── One removal queue for the whole app session ─────────────────────── */
let queue: RemovalQueue<ActivityEntry> | null = null
export function removalQueue(): RemovalQueue<ActivityEntry> {
  if (queue) return queue
  queue = createRemovalQueue<ActivityEntry>({
    /* Removing is idempotent: a row already gone (another device, another tab) counts as removed. */
    send: async (category, id) => {
      try { await activityV2.remove(category as ActivityCategory, id) } catch (e) { if (!isNotFound(e)) throw e }
    },
    windowMs: undoWindowMs,
    store: {
      load: () => localCache.get('activity.v2.pending'),
      save: (items) => localCache.set('activity.v2.pending', items),
    },
  })
  return queue
}
/* Sign-out / account switch: the cached pages are already wiped by the shared cleanup; drop the in-memory queue too. */
on(PRIVATE_DATA_CLEARED, () => { queue = null })

export function readCachedSummary(): ActivitySummary | null { return localCache.get<ActivitySummary>(SUMMARY_KEY) }
export function writeCachedSummary(s: ActivitySummary) { localCache.set(SUMMARY_KEY, s, CACHE_TTL) }
export function dropCachedSummary() { localCache.remove(SUMMARY_KEY) }

export { dayStartIso } from '../lib/dayRange'

function tombsFor(category: ActivityCategory): Set<string> {
  const prefix = `${category}:`
  const out = new Set<string>()
  for (const k of removalQueue().tombstones()) if (k.startsWith(prefix)) out.add(k.slice(prefix.length))
  return out
}

function merge(current: readonly ActivityEntry[], page: readonly ActivityEntry[], category: ActivityCategory, sort: ActivityFilters['sort']) {
  const tombs = tombsFor(category)
  if (sort === 'relevant') {
    /* The server's order IS the order (by engagement, not time): keep it, append new rows, drop removed ones. */
    const seen = new Set<string>()
    const out: ActivityEntry[] = []
    for (const e of [...current, ...page]) if (!tombs.has(e.id) && !seen.has(e.id)) { seen.add(e.id); out.push(e) }
    return out
  }
  const merged = mergePage(current, page, tombs)
  return sort === 'asc' ? merged.reverse() : merged
}

export function useActivityList(category: ActivityCategory, filters: ActivityFilters, pageSize = 30) {
  const isDefault = !filtersActive(filters)
  const cached = React.useMemo(
    () => (isDefault ? localCache.get<ActivityEntry[]>(cacheKey(category)) ?? [] : []),
    [category, isDefault],
  )
  const [items, setItems] = React.useState<ActivityEntry[]>(cached)
  const [status, setStatus] = React.useState<ListStatus>('loading')
  const [error, setError] = React.useState<unknown>(null)
  const [offline, setOffline] = React.useState(false)
  const [serverTime, setServerTime] = React.useState<number | null>(null)
  const [isDone, setIsDone] = React.useState(false)
  const cursor = React.useRef<string | null>(null)
  const done = React.useRef(false)
  const token = React.useRef(0)
  const ctrl = React.useRef<AbortController | null>(null)
  const itemsRef = React.useRef(items)
  React.useEffect(() => { itemsRef.current = items }, [items])

  const filtersKey = `${filters.type ?? ''}|${filters.from ?? ''}|${filters.to ?? ''}|${filters.sort}`

  const fetchPage = React.useCallback((first: 'first' | 'refresh' | 'more'): Promise<void> => {
   const run = async (mode: 'first' | 'refresh' | 'more', retried: boolean): Promise<void> => {
    if (mode === 'more' && (done.current || !cursor.current)) return
    ctrl.current?.abort()
    const ac = new AbortController()
    ctrl.current = ac
    const my = ++token.current
    setStatus(mode === 'first' ? 'loading' : mode === 'refresh' ? 'refreshing' : 'loadingMore')
    try {
      const page = await activityV2.list(category, {
        cursor: mode === 'more' ? cursor.current : null,
        limit: pageSize,
        type: filters.type,
        from: filters.from,
        to: filters.to,
        sort: filters.sort,
        signal: ac.signal,
      })
      if (my !== token.current) return                       // a newer request (or filter) won
      /* Refresh merges page 1 into what is on screen (brief §6.2). With older pages already loaded the cursor
         stays where it was, so the user's place in the list (and the next page) is kept. */
      const onScreen = itemsRef.current
      const keepCursor = mode === 'refresh' && onScreen.length > page.items.length && cursor.current != null
      const next = merge(mode === 'first' ? [] : onScreen, page.items, category, filters.sort)
      if (!keepCursor) { cursor.current = page.nextCursor; done.current = !page.nextCursor }
      setIsDone(done.current)
      setItems(next)
      setServerTime(page.serverTime)
      setOffline(false)
      setError(null)
      setStatus(next.length ? 'ready' : 'empty')
      if (isDefault && mode !== 'more') localCache.set(cacheKey(category), next.slice(0, CACHE_ROWS), CACHE_TTL)
    } catch (e: any) {
      if (my !== token.current || e?.name === 'AbortError') return
      if (e?.code === 'INVALID_CURSOR' && !retried) {                // drop the cursor, reload page 1 once
        cursor.current = null; done.current = false
        return run('first', true)
      }
      setError(e)
      setOffline(isNetworkError(e))
      setStatus(itemsRef.current.length ? 'error-soft' : 'error')
    }
   }
   return run(first, false)
  }, [category, filters.type, filters.from, filters.to, filters.sort, isDefault, pageSize])

  /* Filters changed (or first mount): start over. The list on screen stays (the screen dims it) until the first page
     of the new view replaces it — no blank flash (docs/fixes/BRIEF.md §5.2); on first mount the cached page shows. */
  React.useEffect(() => {
    cursor.current = null
    done.current = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a filter change resets the list; the reset must follow that change
    setItems(cur => (cur.length ? cur : cached))
    setIsDone(false)
    void fetchPage('first')
    return () => { ctrl.current?.abort() }
  }, [filtersKey, category, cached, fetchPage])

  /* A removal anywhere (this screen or another) hides the row; a failure or undo puts it back. */
  React.useEffect(() => removalQueue().subscribe((ev) => {
    const mine = ev.items.filter(p => p.category === category)
    if (!mine.length) return
    if (ev.type === 'pending') {
      const gone = new Set(mine.map(p => p.id))
      setItems(cur => cur.filter(i => !gone.has(i.id)))
    } else if (ev.type === 'undone' || ev.type === 'failed') {
      const back = mine.map(p => p.row).filter((r): r is ActivityEntry => !!r)
      setItems(cur => merge(cur, back, category, filters.sort))
    } else if (ev.type === 'committed') {
      const gone = new Set(mine.map(p => p.id))
      setItems(cur => cur.filter(i => !gone.has(i.id)))
      if (isDefault) {
        const c = localCache.get<ActivityEntry[]>(cacheKey(category))
        if (c) localCache.set(cacheKey(category), c.filter(i => !gone.has(i.id)), CACHE_TTL)
      }
      dropCachedSummary()
    }
  }), [category, filters.sort, isDefault])

  return {
    items,
    status,
    error,
    offline,
    serverTime,
    rateLimited: isRateLimited(error),
    done: isDone,
    loadMore: React.useCallback(() => { if (status === 'ready') void fetchPage('more') }, [status, fetchPage]),
    refresh: React.useCallback(() => fetchPage('refresh'), [fetchPage]),
    retry: React.useCallback(() => fetchPage(itemsRef.current.length && cursor.current ? 'more' : 'first'), [fetchPage]),
    /** Remove a row locally at once (used with the confirmed, non-undoable comment delete). */
    drop: React.useCallback((id: string) => setItems(cur => cur.filter(i => i.id !== id)), []),
  }
}
