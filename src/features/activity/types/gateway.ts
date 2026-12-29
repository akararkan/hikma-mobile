/* =========================================================
   Activity contract — /api/v1/users/me/activity (history + SSE).
   Shapes mirror activityFrom() in services/activity.js.

   Pagination caveat (activity.md §1): `page` is NOT applied
   server-side — walk back by passing the last row's `createdAt`
   as the inclusive `to` bound and dropping the duplicate anchor.
   ========================================================= */

/** UserActivityType enum names (SSE event names verbatim). */
export type ActivityType =
  | 'POST_CREATED' | 'POST_REACTION' | 'POST_COMMENT' | 'POST_COMMENT_REACTION' | 'POST_SHARE' | 'POST_SAVED' | 'REEL_WATCH'
  | 'GLOBAL_SEARCH' | 'HASHTAG_SEARCH' | 'MENTION_LOOKUP' | 'USER_MENTIONED' | 'PROFILE_VIEW' | 'FOLLOWED_USER'
  | 'QNA_QUESTION_CREATED' | 'QNA_QUESTION_SAVED' | 'QNA_ANSWER_CREATED' | 'QNA_REANSWER_CREATED'
  | 'QNA_ANSWER_REACTION' | 'QNA_ANSWER_FEEDBACK'
  | 'RESEARCH_PUBLISHED' | 'RESEARCH_SAVED' | 'RESEARCH_REACTION' | 'RESEARCH_COMMENT' | 'RESEARCH_COMMENT_REACTION'
  | 'STORY_VIEWED' | 'STORY_REACTED' | 'STORY_REPLIED' | 'STORY_POLL_VOTED'
  | 'SOUND_USED'
  | (string & {})

/** What the action touched — thumbnail / avatar / first line / name. */
export interface ActivityPreview {
  thumb: string | null
  avatar: string | null
  text: string | null
  name: string | null
}

export interface ActivityItem {
  id: string
  type: ActivityType | null
  /** Server-rendered sentence, never null when typed. */
  label: string
  subtitle: string
  time: string
  date: string
  createdAt: string
  deepLink: string | null
  preview: ActivityPreview
  [extra: string]: any
}

export interface ActivityListOptions {
  /** Comma-joined into the `types` param. */
  types?: ActivityType[]
  /** ISO instants bounding the window (`to` is the paging cursor). */
  from?: string
  to?: string
  page?: number
  size?: number
  signal?: AbortSignal
}

/** Method syntax on purpose (bivariant) so consumers may declare `(e: any)`. */
export interface ActivityStreamHandlers {
  onActivity?(row: ActivityItem): void
  /** EventSource readyState, or `{ mock: true }` under mock mode. */
  onError?(state: any): void
}

export interface ActivityGateway {
  list(opts?: ActivityListOptions): Promise<ActivityItem[]>
  /** → 204. */
  remove(id: string): Promise<any>
  /** Clear one activity type (or everything). Resolves `{ deleted }`. */
  clear(type?: ActivityType | null): Promise<any>
  /** Live SSE. Returns the unsubscribe fn. */
  stream(handlers?: ActivityStreamHandlers): () => void
}

declare module '@/shared/api/registry' {
  interface Gateways {
    activity: ActivityGateway
  }
}
