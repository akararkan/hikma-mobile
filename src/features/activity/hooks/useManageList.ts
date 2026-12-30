/* =========================================================
   Your activity, manage page: the state of ONE tab's list.

     idle → loading → ready | empty | error
     ready → refreshing | loadingMore → ready | error-soft

   - Cursor paging, 30 a page; the server owns the order, the client
     only appends (lib/manageList.ts, tested).
   - A new sort or filter aborts the request in flight and starts over;
     a late answer for old filters is dropped (request token).
   - INVALID_CURSOR drops the cursor and reloads page 1 once.
   - The page-1 cache of the default view (30 rows, private, wiped on
     sign-out) lets the screen open with content and show the last
     loaded page offline (BRIEF E11).
   - Rows waiting in the deferred-commit queue leave at once and
     come back on Undo or on a failed send.

   The screen calls this once per tab with `enabled` only on the
   tab in view, so a tab opens when first seen and keeps its rows
   while the page is open.
   ========================================================= */
import React from 'react'
import { codeOf, isNetworkError, isRateLimited } from '@/shared/api'
import { localCache } from '@/shared/storage'
import { appendPage, emptyList, firstPage, patchRow, removeKeys, restoreRows, type ListState } from '../lib/manageList'
import { filtersKey, isDefaultFilters, normalizeFilters, toQuery, type ManageFilters } from '../lib/manageFilters'
import { COMMENTS_CATEGORY, LIKES_CATEGORY, tombstoneKeys } from '../lib/manageBulk'
import type { ManageItem, ManageTab } from '../lib/manageWire'
import { activityManage } from '../services/manage'
import { manageQueue } from './manageQueue'

export type ManageStatus = 'idle' | 'loading' | 'ready' | 'refreshing' | 'loadingMore' | 'empty' | 'error' | 'error-soft'

const PAGE = 30
const CACHE_TTL = 7 * 24 * 3600 * 1000
const cacheKey = (tab: ManageTab) => `activity.manage.page1.${tab}`
const categoryOf = (tab: ManageTab) => (tab === 'comments' ? COMMENTS_CATEGORY : tab === 'likes' ? LIKES_CATEGORY : null)
/** Quietly refresh a tab that comes back into view after this long. */
const STALE_MS = 60_000

export function useManageList(tab: ManageTab, rawFilters: ManageFilters, enabled: boolean, timeZone: string) {
  const filters = React.useMemo(() => normalizeFilters(tab, rawFilters), [tab, rawFilters])
  const fKey = filtersKey(tab, filters)
  const isDefault = isDefaultFilters(filters)

  const [list, setListState] = React.useState<ListState>(() => (
    isDefault ? { items: localCache.get<ManageItem[]>(cacheKey(tab)) ?? [], cursor: null, done: false } : emptyList()
  ))
  const [status, setStatus] = React.useState<ManageStatus>('idle')
  const [error, setError] = React.useState<unknown>(null)
  const [offline, setOffline] = React.useState(false)
  const [serverTime, setServerTime] = React.useState<number | null>(null)
  const listRef = React.useRef(list)
  const setList = React.useCallback((fn: (l: ListState) => ListState) => {
    const next = fn(listRef.current)
    listRef.current = next
    setListState(next)
  }, [])
  const token = React.useRef(0)
  const ctrl = React.useRef<AbortController | null>(null)
  const loadedKey = React.useRef<string | null>(null)
  const loadedAt = React.useRef(0)
  const sortRef = React.useRef(filters.sort)
  React.useEffect(() => { sortRef.current = filters.sort }, [filters.sort])

  const run = React.useCallback((first: 'first' | 'refresh' | 'more'): Promise<void> => {
    const attempt = async (mode: 'first' | 'refresh' | 'more', retried: boolean): Promise<void> => {
      if (mode === 'more' && (listRef.current.done || !listRef.current.cursor)) return
      ctrl.current?.abort()
      const ac = new AbortController()
      ctrl.current = ac
      const my = ++token.current
      setStatus(mode === 'first' ? 'loading' : mode === 'refresh' ? 'refreshing' : 'loadingMore')
      try {
        const q = toQuery(tab, filters, timeZone)
        const page = await activityManage.list(tab, { ...q, cursor: mode === 'more' ? listRef.current.cursor : null, limit: PAGE, signal: ac.signal })
        if (my !== token.current) return
        const tombs = tombstoneKeys(tab, manageQueue().tombstones(), page.items)
        const next = mode === 'more' ? appendPage(listRef.current, page, tombs) : firstPage(page, tombs)
        listRef.current = next
        setListState(next)
        setServerTime(page.serverTime)
        setOffline(false)
        setError(null)
        setStatus(next.items.length ? 'ready' : 'empty')
        if (mode !== 'more') {
          loadedKey.current = fKey
          loadedAt.current = Date.now()
          if (isDefault) localCache.set(cacheKey(tab), next.items.slice(0, PAGE), CACHE_TTL)
        }
      } catch (e: any) {
        if (my !== token.current || e?.name === 'AbortError') return
        if (codeOf(e) === 'INVALID_CURSOR' && !retried) {
          listRef.current = { ...listRef.current, cursor: null, done: false }
          return attempt('first', true)
        }
        setError(e)
        setOffline(isNetworkError(e))
        setStatus(listRef.current.items.length ? 'error-soft' : 'error')
      }
    }
    return attempt(first, false)
  }, [tab, filters, fKey, isDefault, timeZone])

  /* First time this tab is seen, or its filters changed: start over. The old rows stay (the screen dims them) until the
     first page of the new view replaces them. A tab seen before and unchanged only refreshes quietly when it is old. */
  React.useEffect(() => {
    if (!enabled) return
    if (loadedKey.current === fKey) {
      if (Date.now() - loadedAt.current > STALE_MS) void run('refresh')
      return
    }
    void run('first')
  }, [enabled, fKey, run])
  React.useEffect(() => () => { ctrl.current?.abort() }, [])

  /* The deferred-commit queue: a row waiting to be sent leaves; Undo or a failed send puts it back in place. */
  React.useEffect(() => {
    const category = categoryOf(tab)
    if (!category) return undefined
    return manageQueue().subscribe((ev) => {
      const mine = ev.items.filter(p => p.category === category)
      if (!mine.length) return
      const rows = mine.map(p => p.row).filter((r): r is ManageItem => !!r)
      if (ev.type === 'pending') {
        setList(l => removeKeys(l, new Set(rows.map(r => r.key))))
      } else if (ev.type === 'undone' || ev.type === 'failed') {
        setList(l => restoreRows(l, rows, sortRef.current))
        setStatus(s => (s === 'empty' ? 'ready' : s))
      } else if (ev.type === 'committed' && isDefault) {
        const keys = new Set(rows.map(r => r.key))
        const c = localCache.get<ManageItem[]>(cacheKey(tab))
        if (c) localCache.set(cacheKey(tab), c.filter(i => !keys.has(i.key)), CACHE_TTL)
      }
    })
  }, [tab, isDefault, setList])

  /* "empty" follows the rows: the last row leaving shows the empty state, an Undo brings the list back. */
  const count = list.items.length
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the status follows the row count (a derived flag that must also survive a refresh in flight)
    setStatus(s => (s === 'ready' && count === 0 ? 'empty' : s === 'empty' && count > 0 ? 'ready' : s))
  }, [count])

  return {
    items: list.items,
    status,
    error,
    offline,
    serverTime,
    rateLimited: isRateLimited(error),
    done: list.done,
    loadMore: React.useCallback(() => { if (status === 'ready') void run('more') }, [status, run]),
    refresh: React.useCallback(() => run('refresh'), [run]),
    retry: React.useCallback(() => run(listRef.current.items.length && listRef.current.cursor ? 'more' : 'first'), [run]),
    /** Rows that left (confirmed delete, a post deleted elsewhere). */
    removeKeys: React.useCallback((keys: ReadonlySet<string>) => setList(l => removeKeys(l, keys)), [setList]),
    /** Rows that came back (a failed bulk delete). */
    putBack: React.useCallback((rows: readonly ManageItem[]) => { setList(l => restoreRows(l, rows, sortRef.current)) }, [setList]),
    patch: React.useCallback((key: string, fn: (i: ManageItem) => ManageItem) => setList(l => patchRow(l, key, fn)), [setList]),
  }
}

export type ManageListApi = ReturnType<typeof useManageList>
