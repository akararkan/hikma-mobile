/* =========================================================
   useGuestPages: one paged public list (reels, posts, a profile's
   posts, a tag's posts, comments, people).

   The cursor is opaque. Rows are de-duplicated by `keyOf` so a
   reel that appears on two pages is shown once. A failure keeps
   what is already on screen; `state` says why nothing is.
   ========================================================= */
import React from 'react'
import type { GuestFailure, GuestPage, GuestRes } from '../types'

export type PagesState = 'loading' | 'ready' | 'empty' | GuestFailure['kind']

export interface GuestPages<T> {
  items: T[]
  setItems: React.Dispatch<React.SetStateAction<T[]>>
  state: PagesState
  refreshing: boolean
  more: boolean
  /** Seconds to wait when the server said slow down. */
  retryAfterSec: number
  loadMore: () => void
  refresh: () => void
  reload: () => void
}

export function useGuestPages<T>(
  fetchPage: (cursor: string | null) => Promise<GuestRes<GuestPage<T>>>,
  keyOf: (row: T) => string,
  opts: { enabled?: boolean; deps?: readonly unknown[] } = {},
): GuestPages<T> {
  const enabled = opts.enabled ?? true
  const [items, setItems] = React.useState<T[]>([])
  const [state, setState] = React.useState<PagesState>('loading')
  const [refreshing, setRefreshing] = React.useState(false)
  const [retryAfterSec, setRetryAfterSec] = React.useState(0)
  const next = React.useRef<string | null>(null)
  const more = React.useRef(true)
  const busy = React.useRef(false)
  const gen = React.useRef(0)
  const fetchRef = React.useRef(fetchPage)
  const keyRef = React.useRef(keyOf)
  React.useEffect(() => { fetchRef.current = fetchPage; keyRef.current = keyOf })

  const run = React.useCallback(async (reset: boolean) => {
    if (busy.current && !reset) return
    if (!reset && !more.current) return
    const mine = ++gen.current
    busy.current = true
    if (reset) { next.current = null; more.current = true }
    const res = await fetchRef.current(reset ? null : next.current)
    if (mine !== gen.current) return
    busy.current = false
    setRefreshing(false)
    if (!res.ok) {
      setRetryAfterSec(res.failure.kind === 'rate_limited' ? res.failure.retryAfterSec : 0)
      setState(prev => (reset || prev === 'loading' ? res.failure.kind : prev))
      return
    }
    next.current = res.value.next
    more.current = !!res.value.next
    setItems(prev => {
      const base = reset ? [] : prev
      const seen = new Set(base.map(keyRef.current))
      const fresh = res.value.items.filter(r => { const k = keyRef.current(r); if (seen.has(k)) return false; seen.add(k); return true })
      const all = base.concat(fresh)
      setState(all.length ? 'ready' : 'empty')
      return all
    })
  }, [])

  const depKey = JSON.stringify(opts.deps ?? [])
  React.useEffect(() => {
    if (!enabled) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new query starts from an empty list
    setItems([]); setState('loading')
    void run(true)
    return () => { gen.current++; busy.current = false }
  }, [enabled, depKey, run])

  return {
    items, setItems, state, refreshing, retryAfterSec,
    get more() { return more.current },
    loadMore: React.useCallback(() => { void run(false) }, [run]),
    refresh: React.useCallback(() => { setRefreshing(true); void run(true) }, [run]),
    reload: React.useCallback(() => { setState('loading'); void run(true) }, [run]),
  }
}
