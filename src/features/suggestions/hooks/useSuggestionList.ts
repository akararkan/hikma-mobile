/* =========================================================
   useSuggestionList — one list of suggested accounts and
   everything a card can do to it (docs/suggestions/BRIEF.md §4.2).

   · Follow is the shared follow write (profiles/followActions):
     optimistic, "Requested" for a private account, rolled back
     with a message when the server refuses. The card then shows
     its new state for one second and leaves; the next slides in.
   · X hides the card at once and offers Undo for 5 seconds. The
     server keeps the account away for 60 days; Undo removes the
     dismissal and puts the card back where it was.
   · "Don't suggest again" is the same with forever = true.
   · One request per card at a time: a double tap is one follow.
   The server already filtered the list; nothing here decides who
   is suggested.
   ========================================================= */
import React from 'react'
import { api, errorText } from '@/shared/api'
import { showToast, toast } from '@/shared/ui'
import { setFollow } from '@/features/profiles/components/followActions'
import { followUiOf } from '@/features/profiles/components/followState'
import { appendUnique, type SuggestedAccount, type SuggestFollow } from '../lib/suggestion'
import type { SuggestionPage } from '../types'
import { sendTimeZoneIfChanged } from '../services/timeZone'

export type SuggestionSource = 'people' | 'popular' | 'followBack'
export type ListStatus = 'idle' | 'loading' | 'ready' | 'error'

export const UNDO_MS = 5000
export const LEAVE_AFTER_FOLLOW_MS = 1000

const TEXT = {
  hidden: 'Suggestion hidden',
  hiddenForever: 'You will not see this suggestion again',
  undo: 'Undo',
}

export interface SuggestionList {
  items: SuggestedAccount[]
  status: ListStatus
  error: unknown
  hasMore: boolean
  loadingMore: boolean
  follow(s: SuggestedAccount): void
  dismiss(s: SuggestedAccount, forever?: boolean): void
  /** Drop a card without a server call (after Block, for example). */
  remove(id: string): void
  loadMore(): void
  reload(opts?: { refresh?: boolean }): Promise<void>
}

function fetchPage(source: SuggestionSource, limit: number, cursor: string | null, refresh = false): Promise<SuggestionPage> {
  if (source === 'popular') return api.suggestions.popular({ limit, cursor })
  if (source === 'followBack') return api.suggestions.followBack({ limit, cursor })
  return api.suggestions.people({ limit, cursor, refresh })
}

export function useSuggestionList(source: SuggestionSource, { limit = 20, enabled = true } = {}): SuggestionList {
  const [items, setItems] = React.useState<SuggestedAccount[]>([])
  const [status, setStatus] = React.useState<ListStatus>(enabled ? 'loading' : 'idle')
  const [error, setError] = React.useState<unknown>(null)
  const [cursor, setCursor] = React.useState<string | null>(null)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const busy = React.useRef(new Set<string>())
  const alive = React.useRef(true)
  const gen = React.useRef(0)

  React.useEffect(() => () => { alive.current = false }, [])

  /* The fetch itself: every state change happens in a promise callback, after the answer, so an effect may
     start it without a cascade of renders. */
  const run = React.useCallback((refresh: boolean): Promise<void> => {
    const g = ++gen.current
    return Promise.resolve()
      .then(() => fetchPage(source, limit, null, refresh))
      .then(page => {
        if (!alive.current || g !== gen.current) return
        setItems(page.items)
        setCursor(page.nextCursor)
        setError(null)
        setStatus('ready')
        /* Quiet hours follow the phone's time zone: tell the server when it changed (one PATCH per change). */
        if (source === 'people') void sendTimeZoneIfChanged()
      }, e => {
        if (!alive.current || g !== gen.current) return
        setError(e)
        setStatus('error')
      })
  }, [source, limit])

  /* Retry and pull to refresh: a retry shows the skeleton again; a refresh keeps the cards while it reads. */
  const reload = React.useCallback(async (opts: { refresh?: boolean } = {}) => {
    if (!opts.refresh) setStatus('loading')
    await run(!!opts.refresh)
  }, [run])

  React.useEffect(() => {
    if (enabled) void run(false)
  }, [enabled, run])

  const loadMore = React.useCallback(() => {
    if (!cursor || loadingMore || status !== 'ready') return
    const g = gen.current
    setLoadingMore(true)
    fetchPage(source, limit, cursor)
      .then(page => {
        if (!alive.current || g !== gen.current) return
        setItems(prev => appendUnique(prev, page.items))
        setCursor(page.nextCursor)
      })
      .catch(() => { /* the next scroll tries again */ })
      .finally(() => { if (alive.current) setLoadingMore(false) })
  }, [cursor, loadingMore, status, source, limit])

  const patch = (id: string, followStatus: SuggestFollow) =>
    setItems(prev => prev.map(x => (x.id === id ? { ...x, followStatus } : x)))
  const remove = React.useCallback((id: string) => setItems(prev => prev.filter(x => x.id !== id)), [])

  const follow = React.useCallback((s: SuggestedAccount) => {
    if (busy.current.has(s.id)) return
    busy.current.add(s.id)
    const before = s.followStatus
    const next = before === 'none'
    const show = (st: any) => {
      const ui = followUiOf(st)
      patch(s.id, ui === 'following' ? 'following' : ui === 'requested' ? 'requested' : 'none')
    }
    setFollow(s.id, next, { wasFollowing: before === 'following', onOptimistic: show })
      .then(st => {
        show(st)
        const ui = followUiOf(st)
        if (next && (ui === 'following' || ui === 'requested')) {
          setTimeout(() => { if (alive.current) remove(s.id) }, LEAVE_AFTER_FOLLOW_MS)
        }
      })
      .catch(e => {
        patch(s.id, before)
        toast.error(errorText(e))
      })
      .finally(() => { busy.current.delete(s.id) })
  }, [remove])

  const dismiss = React.useCallback((s: SuggestedAccount, forever = false) => {
    let at = -1
    setItems(prev => {
      at = prev.findIndex(x => x.id === s.id)
      return prev.filter(x => x.id !== s.id)
    })
    const sent = api.suggestions.dismiss(s.id, forever).catch(() => { /* the server keeps no row; Undo has nothing to undo */ })
    showToast(forever ? TEXT.hiddenForever : TEXT.hidden, 'info', {
      duration: UNDO_MS,
      action: {
        label: TEXT.undo,
        onPress: () => {
          setItems(prev => {
            if (prev.some(x => x.id === s.id)) return prev
            const out = prev.slice()
            out.splice(at < 0 ? 0 : Math.min(at, out.length), 0, s)
            return out
          })
          void sent.then(() => api.suggestions.undoDismiss(s.id)).catch(() => {})
        },
      },
    })
  }, [])

  return {
    items, status, error, hasMore: !!cursor, loadingMore, follow, dismiss, remove, loadMore, reload,
  }
}
