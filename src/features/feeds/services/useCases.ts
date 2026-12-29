/* =========================================================
   Feeds — use cases.

   React-free functions; the FIRST parameter is the gateway
   contract (`FeedGateway`), so each runs against the HTTP driver,
   the in-memory mock or a test double. Distilled from
   screens/TabScreen.tsx and the components next to it:

     · `loadFeedPage` / `createFeedScroll` — one mode → one endpoint,
       the server's session id carried across the pages of a scroll,
       `nextCursor` treated as authoritative (never re-derived from
       item order), null rows dropped, pages merged without
       duplicates and WITHOUT re-sorting (the server composes order);
     · `toggleLike` / `pickReaction` — idempotent like/unlike and the
       "pick the reaction you already have to take it back" rule,
       with optimistic counters (components/useEngagement.ts);
     · `sendFeedback` — hide / show fewer, returning an `undo`;
     · `flushImpressions` — batch + drain the impression queue.

   No toasts, haptics or navigation here: callers show errors.
   ========================================================= */
import { withReaction, type Likeable } from '@/features/posts/services/useCases'
import type {
  FeedEntry, FeedGateway, FeedPage, FeedbackKind, FeedbackScope, ImpressionEvent, ImpressionSurface,
} from '../types'

/* ---------- paging ---------- */

export type FeedMode = 'for-you' | 'latest' | 'top' | 'friends' | 'trending' | 'research' | 'questions'

/** Which wire surface an impression batch is attributed to. */
export const SURFACE_OF: Record<FeedMode, ImpressionSurface> = {
  'for-you': 'FOR_YOU', latest: 'FOLLOWING', top: 'FOLLOWING', friends: 'FRIENDS',
  trending: 'TRENDING', research: 'RESEARCH', questions: 'QUESTIONS',
}

export interface LoadFeedOptions {
  cursor?: string | null
  limit?: number
  /** The session the server gave this scroll; omit on a first page to start a new one. */
  sessionId?: string | null
  signal?: AbortSignal
}

/** Read ONE page of the chosen feed. Rows the adapter could not map (null) are dropped. */
export async function loadFeedPage(gw: FeedGateway, mode: FeedMode, opts: LoadFeedOptions = {}): Promise<FeedPage> {
  const { cursor = null, limit = 20, sessionId = null, signal } = opts
  const args = { cursor, limit, signal }
  const withSession = { ...args, sessionId }
  let page: FeedPage
  switch (mode) {
    case 'latest': page = await gw.following(withSession); break
    case 'top': page = await gw.following({ ...withSession, top: true }); break
    case 'friends': page = await gw.friends(withSession); break
    case 'trending': page = await gw.trending(args); break
    case 'research': page = await gw.research(args); break
    case 'questions': page = await gw.questions(args); break
    default: page = await gw.forYou(withSession)
  }
  return { ...page, items: page.items.filter(Boolean) }
}

/** Identity of a row — kinds share the id space of their own entity, not each other's. */
export const feedKey = (row: FeedEntry): string => `${row.kind || 'POST'}:${row.id}`

/** Append `incoming` after `existing`, skipping rows already present. Order is NEVER re-sorted. */
export function mergeFeedRows(existing: FeedEntry[], incoming: FeedEntry[]): FeedEntry[] {
  const seen = new Set(existing.map(feedKey))
  const added = incoming.filter(r => {
    const k = feedKey(r)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return added.length ? [...existing, ...added] : existing
}

export interface FeedScroll {
  readonly items: FeedEntry[]
  readonly done: boolean
  readonly sessionId: string | null
  readonly allCaughtUp: boolean
  readonly degraded: boolean
  /** First page of a NEW session (open, pull-to-refresh, tab switch). */
  refresh(signal?: AbortSignal): Promise<FeedEntry[]>
  /** The next page of the same session; a no-op once `done`. */
  loadMore(signal?: AbortSignal): Promise<FeedEntry[]>
}

/**
 * A stateful cursor over one feed: remembers `nextCursor` and the server's
 * session id, merges pages without duplicates and never re-sorts. One scroll
 * = one object; `refresh()` resets it and starts a new server session.
 */
export function createFeedScroll(gw: FeedGateway, mode: FeedMode, { pageSize = 20 }: { pageSize?: number } = {}): FeedScroll {
  let items: FeedEntry[] = []
  let cursor: string | null = null
  let sessionId: string | null = null
  let done = false
  let allCaughtUp = false
  let degraded = false
  let inflight: Promise<FeedEntry[]> | null = null

  const read = async (first: boolean, signal?: AbortSignal) => {
    const page = await loadFeedPage(gw, mode, { cursor: first ? null : cursor, limit: pageSize, sessionId: first ? null : sessionId, signal })
    // A first page replaces everything; a cursor page appends.
    items = first ? mergeFeedRows([], page.items) : mergeFeedRows(items, page.items)
    cursor = page.nextCursor
    sessionId = page.sessionId ?? sessionId
    done = page.nextCursor == null
    allCaughtUp = page.allCaughtUp
    degraded = page.degraded
    return items
  }

  return {
    get items() { return items },
    get done() { return done },
    get sessionId() { return sessionId },
    get allCaughtUp() { return allCaughtUp },
    get degraded() { return degraded },
    refresh(signal) { inflight = read(true, signal).finally(() => { inflight = null }); return inflight },
    loadMore(signal) {
      if (done) return Promise.resolve(items)
      // Coalesce a double fire of onEndReached onto one request.
      if (inflight) return inflight
      inflight = read(items.length === 0, signal).finally(() => { inflight = null })
      return inflight
    },
  }
}

/** How many followed posts are newer than `since` — the "New posts" pill. Failure → 0. */
export async function newPostsCount(gw: Pick<FeedGateway, 'newCount'>, since: string | null | undefined): Promise<number> {
  if (!since) return 0
  try {
    const res = await gw.newCount(since)
    return Math.max(0, Number(res?.count) || 0)
  } catch {
    return 0
  }
}

/* ---------- reacting ---------- */

export interface ReactionOutcome<T> {
  /** Draw this immediately. */
  optimistic: T
  /** State after the server answered — adopt it when it differs. */
  settled: T
}

/**
 * Like or unlike. Both endpoints are IDEMPOTENT (set, not flip), so a retried
 * request can never undo the first one; the answer's `reacted` is the truth.
 */
export async function toggleLike<T extends Likeable & { id: string }>(gw: Pick<FeedGateway, 'like' | 'unlike'>, post: T): Promise<ReactionOutcome<T>> {
  const was = !!post.liked
  const optimistic = withReaction(post, !was)
  const res = was ? await gw.unlike(String(post.id)) : await gw.like(String(post.id))
  return { optimistic, settled: withReaction(optimistic, !!res?.reacted) }
}

/** Pick a typed reaction; choosing the one you already have takes the like back. */
export async function pickReaction<T extends Likeable & { id: string }>(
  gw: Pick<FeedGateway, 'like' | 'unlike' | 'react'>, post: T, type: string,
): Promise<ReactionOutcome<T>> {
  if (post.liked && post.myReaction === type) return toggleLike(gw, post)
  const optimistic = withReaction(post, true, type)
  await gw.react(String(post.id), type)
  return { optimistic, settled: optimistic }
}

/* ---------- feedback ---------- */

export interface FeedbackReceipt {
  feedbackId: string
  /** Take the feedback back (e.g. the toast's Undo). */
  undo(): Promise<void>
}

/** Tell the feed "show fewer / not interested / hide" — and get a way to undo it. */
export async function sendFeedback(
  gw: Pick<FeedGateway, 'feedback' | 'undoFeedback'>,
  postId: string, kind: FeedbackKind, scope: FeedbackScope = 'POST', surface: ImpressionSurface = 'FOR_YOU',
): Promise<FeedbackReceipt> {
  const { feedbackId } = await gw.feedback({ postId, kind, scope, surface })
  return { feedbackId, undo: () => gw.undoFeedback(feedbackId) }
}

/* ---------- impressions ---------- */

export const IMPRESSION_BATCH = 40

/**
 * Send up to one batch of queued impressions and return what is still queued.
 * Fire-and-forget by design: on failure the batch is dropped (a retry would
 * turn an outage into a storm) and the rest of the queue is still returned.
 */
export async function flushImpressions(
  gw: Pick<FeedGateway, 'impressions'>, queue: ImpressionEvent[],
  ctx: { surface: ImpressionSurface; sessionId: string | null }, batchSize = IMPRESSION_BATCH,
): Promise<ImpressionEvent[]> {
  if (!queue.length) return queue
  const batch = queue.slice(0, batchSize)
  const rest = queue.slice(batchSize)
  try {
    await gw.impressions({ requestId: ctx.sessionId, surface: ctx.surface, events: batch })
  } catch { /* the data point is gone */ }
  return rest
}
