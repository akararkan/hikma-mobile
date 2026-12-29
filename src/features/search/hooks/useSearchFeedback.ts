/* =========================================================
   Search feedback — impressions, clicks and dwell batched to
   POST /api/v1/search/feedback through the pure FeedbackQueue.

   Contract with the UI: calling these NEVER throws, never awaits
   and never shows anything. The queue flushes on a timer while a
   results screen is mounted, and when the app leaves the
   foreground (the only moment a batch could otherwise be lost).
   One process-wide queue: leaving Explore must not strand events.
   ========================================================= */
import React from 'react'
import { AppState } from 'react-native'
import type { FeedbackEvent } from '../lib/feedbackQueue'
import type { EngineContentItem } from '../types/engine'
import { feedbackQueue as q, noteSearchOpen } from './searchFeedbackSink'

const FLUSH_MS = 5000

export function useSearchFeedback(queryId: string | null | undefined) {
  React.useEffect(() => {
    const id = setInterval(() => { void q().flush() }, FLUSH_MS)
    const sub = AppState.addEventListener('change', s => { if (s !== 'active') void q().drain() })
    return () => { clearInterval(id); sub.remove(); void q().drain() }
  }, [])

  const add = React.useCallback((item: EngineContentItem, position: number, event: FeedbackEvent['event'], dwellMs?: number) => {
    if (!queryId) return
    q().add({ queryId, contentType: item.contentType, contentId: item.id, position, event, dwellMs })
    /* A click opens a viewer: remember where it came from so the viewer can report
       a post-click completion (searchFeedbackSink.reportSearchViewEnd). */
    if (event === 'CLICK') noteSearchOpen({ queryId, contentType: item.contentType, contentId: item.id, position })
  }, [queryId])

  return React.useMemo(() => ({
    impression: (item: EngineContentItem, position: number) => add(item, position, 'IMPRESSION'),
    click: (item: EngineContentItem, position: number) => add(item, position, 'CLICK'),
    complete: (item: EngineContentItem, position: number, dwellMs?: number) => add(item, position, 'WATCH_COMPLETE', dwellMs),
  }), [add])
}
