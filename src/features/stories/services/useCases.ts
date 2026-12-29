/* =========================================================
   Stories — use cases.

   React-free functions; the FIRST parameter is the gateway
   contract (`StoriesGateway` / `HighlightsGateway` /
   `CloseCircleGateway`), so each runs against the HTTP driver, the
   in-memory mock or a test double. Distilled from
   services/storyTray.js, services/storySeen.js and
   components/StoryAuthorPage.tsx. The seen-tracking rules are PURE
   functions over a plain map — persistence (MMKV) stays with the
   caller — which is what makes them testable.

     · `loadTrayEntries` — there is no tray endpoint: fan out one
       `byAuthor` read per followed account, fail-open per author, so a
       403/404 drops that person and never the rail;
     · `orderTray` / `isUnseen` / `markSeen` — a ring means "you haven't
       watched this yet"; seen is a TIMESTAMP, never a boolean, so a
       newer frame relights it; unseen rings first, newest first;
     · `castVote` — optimistic poll tally that moves between sides and
       is replaced by the server's authoritative pair;
     · `countDistinctViewers` — distinct people who saw your frames,
       `null` (unknown) is not zero;
     · `viewStory` — record a view once, never your own.
   ========================================================= */
import type {
  CloseCircleGateway, HighlightsGateway, PollChoice, PollTally, StoriesGateway, StoryEntry,
} from '../types'

/* ---------- the tray ---------- */

/** How many followed accounts we are willing to probe per refresh. */
export const MAX_TRAY_AUTHORS = 24

export interface TrayAuthor { id: string; [key: string]: any }

/** One tray entry = one AUTHOR (not one story): the rail shows people. */
export interface TrayEntry<A extends TrayAuthor = TrayAuthor> {
  authorId: string
  author: A
  /** Raw (relative) cover url; absolutise at render time. */
  cover: string | null
  /** Newest TEXT frame's words, only when no cover exists. */
  preview: string | null
  previewSeed: string | null
  count: number
  /** Epoch ms of the newest frame. */
  at: number
  /** Epoch ms of the LAST frame to expire — the ring dies with it. */
  expiresAt: number | null
}

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() || 0 : 0)

/** Fold an author's live frames into their single tray entry. */
export function trayEntryOf<A extends TrayAuthor>(author: A, stories: StoryEntry[]): TrayEntry<A> {
  const withMedia = stories.find(s => s.thumbnailUrl || s.mediaUrl) || stories[0]
  const cover = withMedia?.thumbnailUrl || withMedia?.mediaUrl || null
  // A text-only stack still has a face: the newest TEXT frame's own words.
  const textFrame = cover
    ? null
    : [...stories].sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).find(s => s.textContent)
  return {
    authorId: author.id,
    author,
    cover,
    preview: textFrame?.textContent || null,
    previewSeed: textFrame?.storyId || null,
    count: stories.length,
    at: stories.reduce((max, s) => Math.max(max, ms(s.createdAt)), 0),
    expiresAt: stories.reduce((max, s) => Math.max(max, ms(s.expiresAt)), 0) || null,
  }
}

/**
 * Assemble the tray for `authors` (the viewer's following list, capped).
 * Fail-open at every level: one author's failed read drops that author only.
 * Result is newest-first; use `orderTray` to float unseen rings to the front.
 */
export async function loadTrayEntries<A extends TrayAuthor>(
  gw: Pick<StoriesGateway, 'byAuthor'>, authors: A[], cap = MAX_TRAY_AUTHORS,
): Promise<TrayEntry<A>[]> {
  const probed = authors.slice(0, cap)
  const settled = await Promise.allSettled(probed.map(a => gw.byAuthor(a.id).then(rows => [a, rows || []] as const)))
  const rows: TrayEntry<A>[] = []
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue
    const [author, stories] = s.value
    if (stories.length) rows.push(trayEntryOf(author, stories))
  }
  return rows.sort((a, b) => b.at - a.at)
}

/* ---------- seen-tracking (pure) ---------- */

/** authorId → epoch ms of the newest frame we opened. */
export type SeenMap = Record<string, number>

/** Stories live 24h, so does anything remembered about them (+ slack). */
export const SEEN_MAX_AGE_MS = 36 * 60 * 60 * 1000
export const SEEN_MAX_ENTRIES = 300

/** Has this author posted something we haven't opened? A stamp, not a flag: newer relights. */
export function isUnseen(seen: SeenMap, authorId: string, newestAt: number): boolean {
  if (!authorId) return true
  const at = Number(seen[String(authorId)] || 0)
  return !at || Number(newestAt || 0) > at
}

/** The map after opening `authorId`'s story up to `newestAt`. Never moves a stamp backwards; prunes old entries. */
export function markSeen(seen: SeenMap, authorId: string, newestAt: number, now = Date.now()): SeenMap {
  if (!authorId) return seen
  const live = Object.entries(seen).filter(([, at]) => Number(at) > 0 && now - Number(at) < SEEN_MAX_AGE_MS)
  const next: SeenMap = Object.fromEntries(live)
  const stamp = Number(newestAt) || now
  next[String(authorId)] = Math.max(Number(next[String(authorId)] || 0), stamp)
  const entries = Object.entries(next)
  if (entries.length <= SEEN_MAX_ENTRIES) return next
  return Object.fromEntries(entries.sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, SEEN_MAX_ENTRIES))
}

/** Unseen rings first, then seen ones; each group newest-first. Stable and non-mutating. */
export function orderTray<E extends { authorId: string; at: number }>(entries: E[], seen: SeenMap): E[] {
  const rank = (e: E) => (isUnseen(seen, e.authorId, e.at) ? 0 : 1)
  return [...entries].sort((a, b) => rank(a) - rank(b) || b.at - a.at)
}

/** Drop entries whose last frame has expired — a ring must not outlive its stories between fan-outs. */
export function sweepExpired<E extends { expiresAt?: number | null }>(entries: E[], now = Date.now()): E[] {
  return entries.filter(e => !e.expiresAt || e.expiresAt > now)
}

/* ---------- viewing ---------- */

/**
 * Record that the viewer opened a frame. Your own frames are never logged and
 * a frame already recorded this session is skipped; both resolve `false`.
 * Fire-and-forget: a failure is swallowed (and the id forgotten so a later open retries).
 */
export async function viewStory(
  gw: Pick<StoriesGateway, 'recordView'>, story: Pick<StoryEntry, 'storyId' | 'authorId'>,
  { viewerId, recorded }: { viewerId: string | null | undefined; recorded: Set<string> },
): Promise<boolean> {
  if (!viewerId || story.authorId === viewerId || recorded.has(story.storyId)) return false
  recorded.add(story.storyId)
  try {
    await gw.recordView(story.storyId)
    return true
  } catch {
    recorded.delete(story.storyId)
    return false
  }
}

/** How many of your own frames are probed for viewers — a rail is not worth an unbounded fan-out. */
export const MAX_VIEW_PROBE = 5

/**
 * Distinct people who have seen YOUR frames (author-only viewer log, one call
 * per frame, capped). `null` means unknown — every probe failed — and is NOT
 * zero: rendering "nobody has seen this" because a request failed would be a lie.
 */
export async function countDistinctViewers(
  gw: Pick<StoriesGateway, 'viewers'>, storyIds: string[], pageSize = 50,
): Promise<number | null> {
  const ids = storyIds.filter(Boolean).slice(0, MAX_VIEW_PROBE)
  if (!ids.length) return null
  const results = await Promise.allSettled(ids.map(id => gw.viewers(id, pageSize)))
  const seen = new Set<string>()
  let answered = false
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    answered = true
    for (const v of r.value || []) if (v?.viewerId) seen.add(String(v.viewerId))
  }
  return answered ? seen.size : null
}

/* ---------- polls ---------- */

export interface PollView {
  myChoice: PollChoice | null
  tally: { voteA: number; voteB: number }
}

/** The tally after the viewer moves to `choice` (off the old side, onto the new). Pure. */
export function withVote(view: PollView, choice: PollChoice): PollView {
  if (view.myChoice === choice) return view
  const tally = { ...view.tally }
  if (view.myChoice === 'A') tally.voteA = Math.max(0, tally.voteA - 1)
  if (view.myChoice === 'B') tally.voteB = Math.max(0, tally.voteB - 1)
  if (choice === 'A') tally.voteA += 1
  else tally.voteB += 1
  return { myChoice: choice, tally }
}

/**
 * Vote (or switch sides). Returns `optimistic` to draw immediately and
 * `settled` — the server's authoritative pair. On failure the gateway error
 * propagates; the caller restores the `view` it passed in.
 */
export async function castVote(
  gw: Pick<StoriesGateway, 'vote'>, pollId: string, view: PollView, choice: PollChoice,
): Promise<{ optimistic: PollView; settled: PollView }> {
  const optimistic = withVote(view, choice)
  if (optimistic === view) return { optimistic, settled: view }
  const res: PollTally = await gw.vote(pollId, choice)
  return {
    optimistic,
    settled: { myChoice: choice, tally: { voteA: Number(res?.voteA) || 0, voteB: Number(res?.voteB) || 0 } },
  }
}

/* ---------- highlights / close circle ---------- */

/**
 * Create a highlight and snapshot `storyIds` into it, one at a time — the server
 * clusters snapshots by createdAt, so a parallel burst could collide in one
 * millisecond. Returns the highlight and the ids that failed to attach.
 */
export async function createHighlightWith(
  gw: Pick<HighlightsGateway, 'create' | 'addStory'>, title: string, storyIds: string[], coverUrl?: string, displayOrder = 0,
) {
  const highlight = await gw.create({ title: title.trim(), coverUrl, displayOrder })
  const failed: string[] = []
  for (const id of storyIds) {
    try { await gw.addStory(highlight.highlightId, id) } catch { failed.push(id) }
  }
  return { highlight, failed }
}

/** Add or remove someone from the close circle and report the new membership. */
export async function setCloseFriend(gw: Pick<CloseCircleGateway, 'add' | 'remove'>, friendId: string, member: boolean): Promise<boolean> {
  if (member) await gw.add(friendId)
  else await gw.remove(friendId)
  return member
}
