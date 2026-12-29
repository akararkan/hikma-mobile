/* =========================================================
   Reels — use cases.

   React-free functions; the FIRST parameter is the gateway contract
   (`ReelsGateway` / `SoundsGateway`), so each runs against the HTTP
   driver, the in-memory mock or a test double. Distilled from
   components/useReelFeed.ts, reelEvents.ts and
   useReelWatchTracker.ts:

     · `loadEngineBatch`   — the For-you engine page: the session id
       and opaque cursor carried between batches, a first page / refresh
       starting a NEW session, and the anonymous 401 → global-ranking
       fallback;
     · `loadLatestReels`   — the legacy day-bucketed feed walked
       backwards until a bucket has rows or the week runs out;
     · `sendReelEvents`    — group raw watch events per reel, chunk to
       the 50-per-call ceiling, and hand back the events to retry once;
     · `recordReelWatch`   — watch HISTORY is not deduped server-side,
       so one continuous view must write exactly once (3s minimum dwell);
     · `removeWatched`     — optimistic history delete;
     · `findSounds`        — blank query browses, otherwise search.

   No UI, no timers: callers own scheduling and presentation.
   ========================================================= */
import type {
  Reel, ReelEvent, ReelsGateway, ReelWellbeing, Sound, SoundCategory, SoundsGateway, WatchedPage,
} from '../types'

/* ---------- the For-you engine ---------- */

export interface EngineState {
  sessionId: string | null
  cursor: string | null
}

export const EMPTY_ENGINE: EngineState = { sessionId: null, cursor: null }

export interface EngineBatch {
  items: Reel[]
  /** Hand this to the next call (`'more'`). */
  state: EngineState
  batchId: string | null
  /** "No more good reels" — the end, not an error. */
  allCaughtUp: boolean
  wellbeing: ReelWellbeing | null
}

/**
 * One batch of the personalised engine. `'first'` and `'refresh'` start a NEW
 * session; `'more'` continues the one in `state`. An anonymous viewer (401)
 * gets the global ranking instead of an error.
 */
export async function loadEngineBatch(
  gw: Pick<ReelsGateway, 'feedV2' | 'forYou'>,
  state: EngineState,
  mode: 'first' | 'more' | 'refresh' = 'first',
  { batch = 10, signal }: { batch?: number; signal?: AbortSignal } = {},
): Promise<EngineBatch> {
  const current = mode === 'more' ? state : EMPTY_ENGINE
  try {
    const res = await gw.feedV2({ batch, sessionId: current.sessionId, cursor: current.cursor, signal })
    return {
      items: res.items.filter(Boolean),
      state: { sessionId: res.sessionId, cursor: res.nextCursor },
      batchId: res.batchId,
      allCaughtUp: res.allCaughtUp,
      wellbeing: res.wellbeing,
    }
  } catch (e: any) {
    if (e?.status !== 401) throw e
    const items = await gw.forYou({ pageSize: batch })
    return { items, state: EMPTY_ENGINE, batchId: null, allCaughtUp: false, wellbeing: null }
  }
}

/* ---------- the legacy day-bucketed feed ---------- */

export const MAX_EMPTY_DAYS = 7

/** 'YYYY-MM-DD' (UTC) of an instant; unparsable → today. */
export function utcDay(d?: Date | string | null): string {
  const date = d ? new Date(d) : new Date()
  return Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10)
}

export function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export interface DayCursor { day: string; emptyDays: number }

/**
 * Walk backwards one UTC day at a time until a bucket has rows or the week runs
 * out. The endpoint has no intra-day cursor, so the next page is always the day
 * before. One request per empty day is the endpoint's shape, not a choice.
 */
export async function loadLatestReels(
  gw: Pick<ReelsGateway, 'feed'>, from: DayCursor = { day: utcDay(), emptyDays: 0 }, pageSize = 20,
): Promise<{ rows: Reel[]; next: DayCursor }> {
  let { day, emptyDays } = from
  while (emptyDays < MAX_EMPTY_DAYS) {
    const rows = await gw.feed({ day, pageSize })
    day = previousDay(day)
    if (rows.length) return { rows, next: { day, emptyDays: 0 } }
    emptyDays += 1
  }
  return { rows: [], next: { day, emptyDays } }
}

/* ---------- watch events ---------- */

export const EVENT_BATCH = 50

export interface SendEventsResult {
  /** Events whose request failed and have not been retried yet — re-queue them. */
  retry: ReelEvent[]
  sent: number
}

/**
 * Group raw observations by reel and send them in ≤50 chunks (the server
 * ignores events naming another reel). Each event gets ONE retry: its `eventId`
 * makes the replay idempotent, so a request that actually landed is not counted
 * twice. Pass the `retried` set between calls to enforce that "once".
 */
export async function sendReelEvents(
  gw: Pick<ReelsGateway, 'sendEvents'>, events: ReelEvent[], retried: WeakSet<object> = new WeakSet(),
): Promise<SendEventsResult> {
  const byReel = new Map<string, ReelEvent[]>()
  for (const e of events) {
    if (!e.reelId) continue
    const list = byReel.get(e.reelId) ?? []
    list.push(e)
    byReel.set(e.reelId, list)
  }
  const retry: ReelEvent[] = []
  let sent = 0
  for (const [reelId, list] of byReel) {
    for (let i = 0; i < list.length; i += EVENT_BATCH) {
      const chunk = list.slice(i, i + EVENT_BATCH)
      try {
        await gw.sendEvents(reelId, chunk)
        sent += chunk.length
      } catch {
        for (const e of chunk) {
          if (retried.has(e)) continue
          retried.add(e)
          retry.push(e)
        }
      }
    }
  }
  return { retry, sent }
}

/* ---------- watch history ---------- */

export const MIN_WATCH_SECONDS = 3

/**
 * Write the viewer's watch HISTORY row for a reel. The endpoint is NOT deduped,
 * so the caller's `recorded` set is the guard: one continuous view writes once,
 * a glance under 3 seconds not at all. Returns whether a row was written.
 */
export async function recordReelWatch(
  gw: Pick<ReelsGateway, 'recordWatch'>, reelId: string, seconds: number,
  { signedIn, recorded }: { signedIn: boolean; recorded: Set<string> },
): Promise<boolean> {
  if (!signedIn || !reelId || seconds < MIN_WATCH_SECONDS || recorded.has(reelId)) return false
  recorded.add(reelId)
  try {
    await gw.recordWatch(reelId, Math.round(seconds))
    return true
  } catch {
    recorded.delete(reelId)   // fire-and-forget, but a failed write may be tried again
    return false
  }
}

/**
 * Delete one entry from the watched history and return the page without it.
 * Throws the gateway error if the server refuses, in which case the caller
 * keeps (or restores) the page it had; `withoutWatched` is the pure optimistic
 * half to draw first.
 */
export async function removeWatched(
  gw: Pick<ReelsGateway, 'deleteWatched'>, page: WatchedPage, entryId: string,
): Promise<WatchedPage> {
  await gw.deleteWatched(entryId)
  return { ...page, items: page.items.filter(w => w.id !== entryId) }
}

/** Optimistic view of the history without an entry — pair with `removeWatched`. */
export const withoutWatched = (page: WatchedPage, entryId: string): WatchedPage =>
  ({ ...page, items: page.items.filter(w => w.id !== entryId) })

/* ---------- sounds ---------- */

/**
 * The sound picker's two ways in: a blank query browses the category (search
 * answers `[]` for blank by contract), anything else searches the approved
 * library, relevance-ordered.
 */
export async function findSounds(
  gw: Pick<SoundsGateway, 'search' | 'byCategory'>, query: string,
  { category, limit = 20 }: { category?: SoundCategory; limit?: number } = {},
): Promise<Sound[]> {
  const q = query.trim()
  return q ? gw.search(q, { category, limit }) : gw.byCategory(category ?? 'PLATFORM_MUSIC', { pageSize: limit })
}
