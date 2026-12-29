/* =========================================================
   Explore — data.

   Only endpoints that already exist; nothing here invents one:

     grid (All)       GET /feed/trending?scope=global&media=true   feed-v2 photo posts + reels with media dimensions
     grid (a topic)   GET /tags/{key}/content?v=2       v2 tag page (thumbnail + duration rows)
                      GET /hashtags/{key}/posts          legacy fallback (light rows)
     trending pills   GET /tags/trending                 (+ /search/trending searches when the v2 engine is on)
     people           posts.suggestionsDetailed → users.whoToFollow
     popular reels    GET /reels/latest
     research / Q&A   GET /feed/research · GET /feed/questions
     impressions      POST /feed/impressions (surface TRENDING)

   Every loader answers `null` / `[]` on failure instead of throwing for the SECTIONS (a dead shelf must not take
   Explore down); only the grid's own page loader throws, because the screen shows its error state.
   ========================================================= */
import React from 'react'
import { AppState } from 'react-native'
import { Image } from 'expo-image'
import { api } from '@/shared/api'
import { http } from '@/shared/api/http.js'
import { assetUrl } from '@/shared/api/config.js'
import { storage } from '@/shared/storage/storage.js'
import * as Crypto from '@/shared/device/crypto'
import { mayAutoLoadPhotos } from '@/features/media/services/mediaPrefs'
import {
  ALL_CHIP, ImpressionTracker, discoveryFromStory, mergeTiles, tileFromReel, tileFromStory, tileFromTagContent, usefulTag,
  type DiscoveryCard, type ExploreChip, type ExploreTile, type Qualified,
} from '@/features/search/explore/explorePlan'

const abs = (u: string | null | undefined): string | null => (u ? assetUrl(u) : null)

/* ---------- the grid ---------- */

export interface GridPage { tiles: ExploreTile[]; nextCursor: string | null }

const PAGE = 24

/** Legacy hashtag rows (`mediaUrl` + a text preview) → tiles. Rows without a picture are dropped. */
function tilesFromHashtagRows(rows: any[]): ExploreTile[] {
  const tiles: ExploreTile[] = []
  for (const r of rows) {
    if (!r?.mediaUrl || !r?.id) continue
    tiles.push({
      key: `POST:${r.id}`, id: String(r.id), contentType: 'POST', path: `/posts/${r.id}`, imageUrl: r.mediaUrl,
      thumbhash: null, blurhash: null, dominantColor: null, focal: null, width: null, height: null,
      isVideo: false, multi: 1, durationMs: null, previewUrl: null, views: 0,
      authorId: String(r.authorId || ''), authorHandle: '', caption: String(r.titlePreview || ''), alt: '',
    })
  }
  return tiles
}

const isMissingEndpoint = (e: any) => {
  const st = e?.status ?? e?.httpStatus
  return st === 404 || st === 405 || st === 501
}

/** A server without GET /feed/trending: stitch a grid from the newest posts of the top few trending tags. One page. */
async function legacyAllGrid(): Promise<GridPage> {
  const top: any[] = await api.tags.trending({ scope: 'ALL', limit: 4 }).catch(() => [])
  const pages = await Promise.allSettled(top.slice(0, 3).map(t => api.tags.hashtagPosts(String(t.tag), { pageSize: 12 })))
  const rows = pages.flatMap(p => (p.status === 'fulfilled' ? p.value : []))
  /* Interleave nothing fancy — newest first across the tags, de-duplicated. */
  rows.sort((a: any, b: any) => String(b?.createdAt || '').localeCompare(String(a?.createdAt || '')))
  return { tiles: mergeTiles([], tilesFromHashtagRows(rows)), nextCursor: null }
}

export async function fetchGridPage(
  chip: ExploreChip,
  cursor: string | null,
  opts: { engineOn: boolean; signal?: AbortSignal },
): Promise<GridPage> {
  if (!chip.tag) {
    try {
      /* media=true: only posts with a picture or a video, widened with the newest photo posts and reels — without it a
         young network's trending page is almost all text and the grid stayed nearly empty. A server without the
         flag ignores it, and the tile filter below still drops anything without media. */
      const res: any = await http.get('/api/v1/feed/trending', { cursor: cursor || undefined, limit: PAGE, scope: 'global', media: true }, { signal: opts.signal })
      const tiles = (res?.items || []).map((s: any) => tileFromStory(s, abs)).filter(Boolean) as ExploreTile[]
      return { tiles: mergeTiles([], tiles), nextCursor: res?.nextCursor || null }
    } catch (e: any) {
      if (e?.name === 'AbortError' || !isMissingEndpoint(e)) throw e
      return legacyAllGrid()
    }
  }
  if (opts.engineOn) {
    try {
      const r: any = await api.tagEngine.content(chip.tag, { tab: 'top', cursor: cursor || undefined, limit: PAGE, signal: opts.signal })
      const tiles = (r?.items || []).map((i: any) => tileFromTagContent(i, abs)).filter(Boolean) as ExploreTile[]
      return { tiles: mergeTiles([], tiles), nextCursor: r?.nextCursor || null }
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e
      /* An engine that went away mid-session: fall through to the legacy tag feed. */
    }
  }
  const rows: any[] = await api.tags.hashtagPosts(chip.tag, { cursor: cursor || undefined, pageSize: PAGE })
  const last = rows.length ? rows[rows.length - 1]?.createdAt : null
  return { tiles: tilesFromHashtagRows(rows), nextCursor: rows.length >= PAGE && last ? String(last) : null }
}

export interface GridState {
  tiles: ExploreTile[]
  loading: boolean
  loadingMore: boolean
  refreshing: boolean
  error: any
  ended: boolean
}

const EMPTY: GridState = { tiles: [], loading: true, loadingMore: false, refreshing: false, error: null, ended: false }

/**
 * The grid for one chip. A chip change aborts the previous request and starts clean. A page that filters down to
 * almost nothing (a trending page is full of text posts) tops itself up, at most twice, so the grid never stalls.
 */
export function useExploreGrid(chip: ExploreChip, engineOn: boolean) {
  const [state, setState] = React.useState<GridState>(EMPTY)
  const cursor = React.useRef<string | null>(null)
  const busy = React.useRef(false)
  const ctl = React.useRef<AbortController | null>(null)
  const gen = React.useRef(0)
  /* The authoritative tile list. State mirrors it; decisions (top-up, de-dupe) read THIS, never an updater closure. */
  const tilesRef = React.useRef<ExploreTile[]>([])
  const chipRef = React.useRef(chip)
  chipRef.current = chip
  const engineRef = React.useRef(engineOn)
  engineRef.current = engineOn

  const run = React.useCallback(async (kind: 'first' | 'more' | 'refresh', topUp = 0) => {
    if (busy.current && kind === 'more') return
    if (kind === 'more' && cursor.current === null) return
    ctl.current?.abort()
    const mine = ++gen.current
    const c = new AbortController()
    ctl.current = c
    busy.current = true
    if (kind !== 'more') cursor.current = null
    if (kind === 'first') tilesRef.current = []
    setState(s => ({
      ...(kind === 'first' ? { ...EMPTY } : s),
      loading: kind === 'first',
      refreshing: kind === 'refresh',
      loadingMore: kind === 'more',
      error: null,
    }))
    try {
      const page = await fetchGridPage(chipRef.current, kind === 'more' ? cursor.current : null, { engineOn: engineRef.current, signal: c.signal })
      if (mine !== gen.current) return
      cursor.current = page.nextCursor
      const nextTiles = mergeTiles(kind === 'more' ? tilesRef.current : [], page.tiles)
      tilesRef.current = nextTiles
      setState({ tiles: nextTiles, loading: false, loadingMore: false, refreshing: false, error: null, ended: page.nextCursor === null })
      busy.current = false
      if (mayAutoLoadPhotos()) void Image.prefetch(page.tiles.slice(0, 9).map(t => t.imageUrl).filter(Boolean) as string[])
      /* Top up a thin page (a trending page is full of text posts, which have no picture). */
      if (page.nextCursor !== null && nextTiles.length < 18 && topUp < 2) void run('more', topUp + 1)
    } catch (e: any) {
      if (e?.name === 'AbortError' || mine !== gen.current) return
      busy.current = false
      setState(s => ({ ...s, loading: false, loadingMore: false, refreshing: false, error: e }))
    }
  }, [])

  /* A chip (or an engine switch) is a fresh grid. */
  React.useEffect(() => {
    void run('first')
    return () => { ctl.current?.abort() }
  }, [chip.key, run])

  return {
    ...state,
    reload: React.useCallback(() => run('first'), [run]),
    refresh: React.useCallback(() => run('refresh'), [run]),
    loadMore: React.useCallback(() => run('more'), [run]),
  }
}

/* ---------- the chip row ---------- */

const CHIP_KEY = 'explore_chip_v1'

export function readStoredChip(): string | null {
  try { return storage.getItem(CHIP_KEY) || null } catch { return null }
}
export function storeChip(key: string) {
  try { storage.setItem(CHIP_KEY, key) } catch { /* private mode / full disk: the selection just is not remembered */ }
}
export { ALL_CHIP }

/* ---------- sections ---------- */

export interface TrendingPill { tag: string; label: string; count: number }
export interface PersonCard {
  id: string; name: string; handle: string; avatar: string | null; thumbhash: string | null
  verified: boolean; isFollowing: boolean; reason: string
}

export async function fetchTrendingPills(): Promise<TrendingPill[]> {
  try {
    const rows: any[] = await api.tags.trending({ scope: 'ALL', limit: 20 })
    return rows
      .map(r => ({ tag: String(r?.tag || ''), label: `#${String(r?.tag || '')}`, count: Number(r?.usageCount) || 0 }))
      .filter(r => usefulTag(r.tag))
  } catch { return [] }
}

export async function fetchPeople(): Promise<PersonCard[]> {
  const map = (u: any): PersonCard => ({
    id: String(u.candidateId ?? u.id),
    name: String(u.full || u.fullName || u.displayName || '') || 'Member',
    handle: String(u.handle || u.username || ''),
    avatar: u.profileImage ?? u.avatarUrl ?? null,
    thumbhash: u.profileImageThumbhash ?? null,
    verified: !!u.verified,
    isFollowing: !!u.isFollowing,
    reason: String(u.reason || ''),
  })
  try {
    const rows: any[] = await api.posts.suggestionsDetailed({ limit: 12 })
    if (rows.length >= 3) return rows.map(map)
  } catch { /* fall through to the popular list */ }
  try {
    const alt: any[] = await api.users.whoToFollow({ limit: 12 })
    return alt.map(u => ({ ...map(u), reason: 'Popular on Nibras' }))
  } catch { return [] }
}

export async function fetchPopularReels(): Promise<ExploreTile[]> {
  try {
    const res: any = await http.get('/api/v1/reels/latest', { limit: 12 })
    /* A reel with no cover frame would be a grey box on the shelf: only reels with a picture are shown. */
    return ((res?.items || []).map((r: any) => tileFromReel(r, abs)) as (ExploreTile | null)[])
      .filter((t): t is ExploreTile => !!t && !!t.imageUrl)
  } catch { return [] }
}

export async function fetchDiscovery(): Promise<DiscoveryCard[]> {
  const [res, qs] = await Promise.allSettled([
    http.get('/api/v1/feed/research', { limit: 6 }),
    http.get('/api/v1/feed/questions', { limit: 6 }),
  ])
  const take = (r: PromiseSettledResult<any>) =>
    r.status === 'fulfilled' ? ((r.value?.items || []).map((s: any) => discoveryFromStory(s, abs)).filter(Boolean) as DiscoveryCard[]) : []
  const a = take(res), b = take(qs)
  /* Interleave so neither kind crowds the other out. */
  const out: DiscoveryCard[] = []
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < 8; i++) {
    if (b[i]) out.push(b[i])
    if (a[i] && out.length < 8) out.push(a[i])
  }
  return out
}

export async function fetchPopularSearches(): Promise<string[]> {
  try {
    const r: any = await api.searchEngine.trending({ limit: 8 })
    return (r?.searches || []).map(String).slice(0, 8)
  } catch { return [] }
}

/* ---------- impressions ---------- */

const FLUSH_MS = 4000
const MAX_BATCH = 40

interface PendingImpression { eventId: string; postId: string; position: number; visibleMs: number; visiblePct: number }

/**
 * Batches "seen ≥ 1 s" tiles of the main grid to /feed/impressions (surface TRENDING). Its own queue on purpose: the
 * shared feed queue holds ONE process-wide surface, and Explore must not retarget the home feed's. Failures are
 * swallowed — a lost impression costs one data point, never the screen.
 */
export class ImpressionQueue {
  private queue: PendingImpression[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  note(items: readonly Qualified[]) {
    for (const x of items) {
      const id = x.key.split(':')[1]
      if (!id) continue
      this.queue.push({ eventId: Crypto.randomUUID(), postId: id, position: Math.max(0, x.position), visibleMs: 1000, visiblePct: 60 })
    }
    if (this.queue.length >= MAX_BATCH) { void this.flush(); return }
    if (this.queue.length && !this.timer) this.timer = setTimeout(() => { void this.flush() }, FLUSH_MS)
  }

  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    if (!this.queue.length) return
    const batch = this.queue.slice(0, MAX_BATCH)
    this.queue = this.queue.slice(MAX_BATCH)
    try { await api.feed.impressions({ surface: 'TRENDING', events: batch }) } catch { /* one lost data point */ }
    if (this.queue.length) this.timer = setTimeout(() => { void this.flush() }, FLUSH_MS)
  }
}

/** The tracker + queue for one mounted Explore. Flushes when the app leaves the foreground and on unmount. */
export function useExploreImpressions() {
  const [parts] = React.useState(() => ({ tracker: new ImpressionTracker(1000), queue: new ImpressionQueue() }))
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s !== 'active') void parts.queue.flush() })
    return () => { sub.remove(); void parts.queue.flush() }
  }, [parts])
  return parts
}
