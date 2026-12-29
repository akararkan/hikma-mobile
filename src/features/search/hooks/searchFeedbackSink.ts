/* =========================================================
   The one process-wide search feedback queue + attribution.

   Kept in its own module (no React, no screens) so viewers in
   other features — the post detail screen, the reel pager — can
   report a post-click completion without importing the search
   feature's UI graph.
   ========================================================= */
import { AppState } from 'react-native'
import { api } from '@/shared/api'
import { FeedbackQueue, type FeedbackEvent } from '../lib/feedbackQueue'
import { SearchAttribution } from '../lib/searchAttribution'

let queue: FeedbackQueue | null = null
export const feedbackQueue = (): FeedbackQueue =>
  (queue ??= new FeedbackQueue({ send: events => api.searchEngine.feedback(events) }))

let attribution: SearchAttribution | null = null
const attr = (): SearchAttribution => {
  if (!attribution) {
    attribution = new SearchAttribution()
    /* Dwell is time spent LOOKING: the clocks stop while the app is in the background. */
    AppState.addEventListener('change', s => {
      if (s === 'active') attribution?.resumeAll()
      else attribution?.pauseAll()
    })
  }
  return attribution
}

/** A search result was opened (called with the click). */
export function noteSearchOpen(e: Pick<FeedbackEvent, 'queryId' | 'contentType' | 'contentId' | 'position'>): void {
  try { attr().note(e) } catch { /* never throws into the UI */ }
}

/**
 * A viewer closed, or a reel played to its end. Sends a WATCH_COMPLETE attributed to the
 * search that opened it when the engagement qualifies; a no-op for anything not opened
 * from search. Never throws, never awaits.
 */
export function reportSearchViewEnd(contentId: string | null | undefined, opts: { completed?: boolean; dwellMs?: number } = {}): void {
  if (!contentId) return
  try {
    const ev = attribution ? attribution.end(String(contentId), opts) : null
    if (ev) {
      feedbackQueue().add(ev)
      void feedbackQueue().flush()
    }
  } catch { /* swallow: a lost signal never costs the viewer anything */ }
}
