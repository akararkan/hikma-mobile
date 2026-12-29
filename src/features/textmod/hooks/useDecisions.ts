/* The list behind Settings > Safety > Your recent decisions: first page, "show more", refresh, and fail soft. */
import React from 'react'
import { api } from '@/shared/api'
import type { DecisionRow } from '../types'
import { isNoRoute } from '../lib/decisions'

export interface DecisionsState {
  items: DecisionRow[]
  loading: boolean
  failed: boolean
  hasMore: boolean
  loadMore: () => void
  reload: () => void
  patch: (decisionId: string, change: Partial<DecisionRow>) => void
}

export function useDecisions(): DecisionsState {
  const [items, setItems] = React.useState<DecisionRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [failed, setFailed] = React.useState(false)
  const [cursor, setCursor] = React.useState<string | null>(null)
  const alive = React.useRef(true)
  const inflight = React.useRef(false)

  const fetchPage = React.useCallback(async (after: string | null) => {
    if (inflight.current) return
    inflight.current = true
    setLoading(true)
    try {
      const page = await (api as any).textmod.myDecisions({ limit: 30, cursor: after })
      if (!alive.current) return
      setItems(cur => (after ? [...cur, ...page.items] : page.items))
      setCursor(page.nextCursor)
      setFailed(false)
    } catch (e) {
      /* An older server has no such route (404 / 405): that is "nothing here yet", not a failure to retry. */
      if (alive.current) {
        if (isNoRoute(e)) { setItems([]); setCursor(null); setFailed(false) } else setFailed(true)
      }
    } finally {
      inflight.current = false
      if (alive.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    alive.current = true
    void fetchPage(null)
    return () => { alive.current = false }
  }, [fetchPage])

  return {
    items, loading, failed,
    hasMore: !!cursor,
    loadMore: () => { if (cursor) void fetchPage(cursor) },
    reload: () => { void fetchPage(null) },
    patch: (decisionId, change) => setItems(cur => cur.map(d => (d.decisionId === decisionId ? { ...d, ...change } : d))),
  }
}
