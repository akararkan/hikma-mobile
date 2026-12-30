/* =========================================================
   Explore — the pure half.

   Everything here is a plain function over plain data (no React, no
   native modules, no path aliases) so it runs under `node --test`
   and the screen can stay a thin shell over it:

     tileFromStory / tileFromReel   raw wire rows → one ExploreTile
     planBlocks                     tiles → mosaic blocks (stable)
     composeRows                    blocks + sections → the list rows
     blockHeight                    exact, data-independent heights
     buildChips / resolveChip       the topic chip row model
     ImpressionTracker              "seen ≥ 1 s" bookkeeping
     tileLabel                      the screen-reader sentence

   THE MOSAIC. Three columns. A block is either a "feature" block
   (one big 2×2 tile + two small tiles stacked beside it, big on the
   start side, then the end side on the next feature block) or a
   "triple" block (three small tiles in a row). Every tile is a
   fixed square cell, so a block's height is a pure function of the
   screen width — the list never has to measure anything and nothing
   shifts when an image arrives.

   STABILITY. Appending a page must never re-deal tiles that are
   already on screen, so a block is only planned once SIX tiles
   remain (the feature lookahead window) or the feed has ended; the
   same inputs always give the same blocks.
   ========================================================= */

export type TileContentType = 'POST' | 'REEL'

export interface ExploreTile {
  key: string
  id: string
  contentType: TileContentType
  /** expo-router path opened on tap. */
  path: string
  imageUrl: string | null
  thumbhash: string | null
  blurhash: string | null
  dominantColor: string | null
  /** 0..1 focal point of the crop, when the author set one. */
  focal: { x: number; y: number } | null
  width: number | null
  height: number | null
  isVideo: boolean
  /** More than one item in the post (album / carousel). */
  multi: number
  durationMs: number | null
  /** A source for the muted autoplay preview of a featured tile. */
  previewUrl: string | null
  views: number
  authorId: string
  authorHandle: string
  caption: string
  alt: string
}

export type BlockKind = 'FEATURE_START' | 'FEATURE_END' | 'TRIPLE' | 'PARTIAL'

export interface TileBlock {
  id: string
  kind: BlockKind
  /** For feature blocks: tiles[0] is the BIG one. */
  tiles: ExploreTile[]
}

export type SectionId = 'trending' | 'people' | 'reels' | 'discovery' | 'directory'

export type ExploreRow =
  | { type: 'block'; key: string; block: TileBlock }
  | { type: 'section'; key: string; section: SectionId }

/* ---------- wire → tile ---------- */

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

type Abs = (u: string | null | undefined) => string | null

function focalOf(f: any): { x: number; y: number } | null {
  return f && typeof f.x === 'number' && typeof f.y === 'number' ? { x: clamp01(f.x), y: clamp01(f.y) } : null
}

/** A feed-v2 story (`{ storyId, kind, post: PostCard }`) → a tile, or null when it has no picture to show. */
export function tileFromStory(story: any, abs: Abs): ExploreTile | null {
  if (!story || story.kind === 'REELS_UNIT') return null
  const p = story.post
  if (!p || !p.id) return null
  if (p.entityType && p.entityType !== 'POST') return null          // research / Q&A have their own sections
  const media: any[] = Array.isArray(p.media) ? p.media : []
  const lead = media.find(m => m && (m.type === 'IMAGE' || m.type === 'VIDEO'))
  if (!lead) return null
  const isVideo = lead.type === 'VIDEO'
  const image = abs(isVideo ? (lead.posterUrl || null) : (lead.url || null))
  if (!image) return null
  const isReel = p.postType === 'REEL'
  const id = String(p.id)
  const contentType: TileContentType = isReel ? 'REEL' : 'POST'
  return {
    key: `${contentType}:${id}`,
    id,
    contentType,
    path: isReel ? `/reels/${id}` : `/posts/${id}`,
    imageUrl: image,
    thumbhash: str(lead.thumbhash) || null,
    blurhash: str(lead.blurHash || lead.blurhash) || null,
    dominantColor: str(lead.dominantColor) || null,
    focal: focalOf(lead.focal),
    width: num(lead.width),
    height: num(lead.height),
    isVideo: isVideo || isReel,
    multi: media.filter(m => m && (m.type === 'IMAGE' || m.type === 'VIDEO')).length,
    durationMs: num(lead.durationMs),
    previewUrl: isVideo ? abs(lead.hlsUrl || lead.url || null) : null,
    views: Math.max(0, Number(p.counts?.views) || 0),
    authorId: str(p.author?.id),
    authorHandle: str(p.author?.username),
    caption: str(p.text?.preview),
    alt: str(lead.altText),
  }
}

/** A Reels-engine card (`/reels/latest`, `/reels/feed`) → a tile. */
export function tileFromReel(r: any, abs: Abs): ExploreTile | null {
  const id = String(r?.reelId ?? r?.id ?? '')
  if (!id) return null
  const image = abs(r?.video?.posterUrl || r?.posterUrl || null)
  if (!image) return null
  return {
    key: `REEL:${id}`,
    id,
    contentType: 'REEL',
    /* These cards come from GET /reels/latest: opening one keeps walking the newest reels (`latest` is an open source, not a tab). */
    path: `/reels/${id}?src=latest`,
    imageUrl: image,
    thumbhash: str(r?.video?.thumbhash || r?.thumbhash) || null,
    blurhash: str(r?.video?.blurHash || r?.blurHash) || null,
    dominantColor: str(r?.video?.dominantColor || r?.dominantColor) || null,
    focal: null,
    width: num(r?.video?.width),
    height: num(r?.video?.height),
    isVideo: true,
    multi: 1,
    durationMs: num(r?.video?.durationMs ?? r?.durationMs),
    previewUrl: abs(r?.video?.hlsUrl || r?.video?.url || null),
    views: Math.max(0, Number(r?.viewCount ?? r?.counts?.views ?? r?.counts?.likes) || 0),
    authorId: str(r?.creator?.id || r?.author?.id),
    authorHandle: str(r?.creator?.username || r?.creator?.handle || r?.author?.username),
    caption: str(r?.text || r?.caption),
    alt: '',
  }
}

/** A v2 tag-page content row (`GET /tags/{key}/content`) → a tile. Those rows carry a thumbnail and a duration only. */
export function tileFromTagContent(i: any, abs: Abs): ExploreTile | null {
  const id = str(i?.id)
  const image = abs(i?.thumbnailUrl || null)
  if (!id || !image) return null
  const isReel = i?.contentType === 'REEL'
  const item = i?.item && typeof i.item === 'object' ? i.item : null
  return {
    key: `${isReel ? 'REEL' : 'POST'}:${id}`,
    id,
    contentType: isReel ? 'REEL' : 'POST',
    path: isReel ? `/reels/${id}` : `/posts/${id}`,
    imageUrl: image,
    thumbhash: null, blurhash: null, dominantColor: null, focal: null,
    width: num(item?.width), height: num(item?.height),
    isVideo: isReel || typeof i?.durationSec === 'number',
    multi: 1,
    durationMs: typeof i?.durationSec === 'number' ? Math.round(i.durationSec * 1000) : null,
    previewUrl: null,
    views: 0,
    authorId: str(i?.author?.id),
    authorHandle: str(i?.author?.handle),
    caption: str(i?.caption),
    alt: '',
  }
}

export interface DiscoveryCard {
  key: string
  kind: 'RESEARCH' | 'QUESTION'
  id: string
  path: string
  title: string
  authorName: string
  authorHandle: string
  cover: string | null
  comments: number
  views: number
}

/** A research / Q&A feed story → a discovery card (every member can publish both; no account-type labels). */
export function discoveryFromStory(story: any, abs: Abs): DiscoveryCard | null {
  const p = story?.post
  if (!p || !p.id) return null
  const kind = p.entityType === 'RESEARCH' ? 'RESEARCH' : p.entityType === 'QUESTION' ? 'QUESTION' : null
  if (!kind) return null
  /* research / question previews are "title — body" (FeedPipeline.preview): a card shows the title only */
  const preview = str(p.text?.preview).trim()
  const cut = preview.indexOf(' — ')
  const title = (cut < 0 ? preview : preview.slice(0, cut)).trim()
  if (!title) return null
  const media: any[] = Array.isArray(p.media) ? p.media : []
  const img = media.find(m => m && m.type === 'IMAGE' && m.url)
  const id = String(p.id)
  return {
    key: `${kind}:${id}`,
    kind,
    id,
    path: kind === 'RESEARCH' ? `/research/${id}` : `/qna/${id}`,
    title,
    authorName: str(p.author?.displayName) || str(p.author?.username),
    authorHandle: str(p.author?.username),
    cover: img ? abs(img.url) : null,
    comments: Math.max(0, Number(p.counts?.comments) || 0),
    views: Math.max(0, Number(p.counts?.views) || 0),
  }
}

/** Drop rows already in `have` (a ranked merge can re-emit a row across pages; a duplicate key is a hard crash in FlashList). */
export function mergeTiles(have: ExploreTile[], more: ExploreTile[]): ExploreTile[] {
  const seen = new Set(have.map(t => t.key))
  /* The same picture twice (a repost carries the original's media) reads as a glitch side by side: one tile per image. */
  const images = new Set(have.map(t => t.imageUrl).filter(Boolean) as string[])
  const out = have.slice()
  for (const t of more) {
    if (seen.has(t.key) || (t.imageUrl && images.has(t.imageUrl))) continue
    seen.add(t.key)
    if (t.imageUrl) images.add(t.imageUrl)
    out.push(t)
  }
  return out
}

/* ---------- the mosaic ---------- */

/** How many upcoming tiles a feature block may pick its big tile from. */
export const FEATURE_WINDOW = 6
const TILES_PER_BLOCK = 3
/** The repeating block pattern: big tile start-side, a row of three, big tile end-side, a row of three. */
const PATTERN: BlockKind[] = ['FEATURE_START', 'TRIPLE', 'FEATURE_END', 'TRIPLE']

export const isFeature = (k: BlockKind) => k === 'FEATURE_START' || k === 'FEATURE_END'

/**
 * Deals tiles into blocks. `final` = no more pages are coming, so a short remainder becomes a PARTIAL row instead of
 * waiting for tiles that will never arrive. Re-running with more tiles never changes a block already returned.
 */
export function planBlocks(tiles: ExploreTile[], final = false): { blocks: TileBlock[]; pending: ExploreTile[] } {
  const queue = tiles.slice()
  const blocks: TileBlock[] = []
  let b = 0
  while (queue.length) {
    const kind = PATTERN[b % PATTERN.length]
    if (queue.length < FEATURE_WINDOW && !final) break
    if (queue.length < TILES_PER_BLOCK) {
      blocks.push({ id: `b${b}`, kind: 'PARTIAL', tiles: queue.splice(0, queue.length) })
      break
    }
    let take: ExploreTile[]
    if (isFeature(kind)) {
      /* The big tile: the first VIDEO within the window (a moving picture earns the big slot), else simply the first. */
      const win = Math.min(FEATURE_WINDOW, queue.length)
      let pick = 0
      for (let i = 0; i < win; i++) { if (queue[i].isVideo) { pick = i; break } }
      const big = queue.splice(pick, 1)[0]
      take = [big, ...queue.splice(0, 2)]
    } else {
      take = queue.splice(0, TILES_PER_BLOCK)
    }
    blocks.push({ id: `b${b}`, kind, tiles: take })
    b++
  }
  return { blocks, pending: queue }
}

/** Exact pixel height of a block for a grid `width` and `gap`. */
export function blockHeight(kind: BlockKind, width: number, gap: number): number {
  const cell = cellSize(width, gap)
  return isFeature(kind) ? cell * 2 + gap : cell
}

/** Exact (fractional) cell edge: three cells and two gaps fill the width edge to edge, no leftover sliver. */
export function cellSize(width: number, gap: number): number {
  return (width - gap * 2) / 3
}

/** Where each discovery section sits: after this many blocks (clamped to the end when the grid is shorter). */
export const SECTION_PLAN: readonly { id: SectionId; afterBlocks: number }[] = [
  { id: 'trending', afterBlocks: 2 },
  { id: 'people', afterBlocks: 4 },
  { id: 'reels', afterBlocks: 6 },
  { id: 'discovery', afterBlocks: 8 },
]

/**
 * Interleaves sections between blocks. `directory` (the quick links) always closes the list. A section whose slot is
 * past the end of the grid is appended in order, so a short or empty grid still shows every section.
 */
export function composeRows(
  blocks: TileBlock[],
  opts: { sections?: ReadonlySet<SectionId> | null; plan?: typeof SECTION_PLAN } = {},
): ExploreRow[] {
  const plan = opts.plan ?? SECTION_PLAN
  const want = (id: SectionId) => (opts.sections ? opts.sections.has(id) : true)
  const rows: ExploreRow[] = []
  const placed = new Set<SectionId>()
  const place = (id: SectionId) => {
    if (placed.has(id) || !want(id)) return
    placed.add(id)
    rows.push({ type: 'section', key: `s:${id}`, section: id })
  }
  blocks.forEach((block, i) => {
    rows.push({ type: 'block', key: `blk:${block.id}`, block })
    for (const s of plan) if (s.afterBlocks === i + 1) place(s.id)
  })
  for (const s of plan) place(s.id)
  place('directory')
  return rows
}

/* ---------- topic chips ---------- */

export interface ExploreChip { key: string; label: string; tag: string | null }

export const ALL_CHIP: ExploreChip = { key: 'all', label: 'All', tag: null }

/** 'All' first, then the trending tags (case-insensitive de-dupe, empty names dropped). */
/** A tag worth offering as a topic: at least two letters (2026-12-25). A one-character tag such as "#t" is almost
    always a typo or a half-typed word, and on the leaderboard it reads as junk. Counts code points, so a two-letter
    Arabic or Kurdish tag stays. */
export function usefulTag(tag: string | null | undefined): boolean {
  const name = str(tag).trim().replace(/^#+/, '')
  return [...name].length >= 2
}

export function buildChips(tags: readonly { tag?: string | null }[] | null | undefined, limit = 12): ExploreChip[] {
  const out: ExploreChip[] = [ALL_CHIP]
  const seen = new Set<string>(['all'])
  for (const t of tags ?? []) {
    const name = str(t?.tag).trim().replace(/^#/, '')
    const k = name.toLowerCase()
    if (!usefulTag(name) || seen.has(k)) continue
    seen.add(k)
    out.push({ key: k, label: `#${name}`, tag: name })
    if (out.length > limit) break
  }
  return out
}

/** The remembered chip if it is still offered, else 'All'. */
export function resolveChip(stored: string | null | undefined, chips: readonly ExploreChip[]): ExploreChip {
  const k = str(stored).toLowerCase()
  return chips.find(c => c.key === k) ?? ALL_CHIP
}

/* ---------- impressions ---------- */

export interface Qualified { key: string; position: number }

/**
 * "Seen" = visible for at least `dwellMs` (default 1 s), once per key per tracker. Feed `update` the keys currently
 * visible (with positions) whenever viewability changes AND on a short timer; it returns the keys that just qualified.
 */
export class ImpressionTracker {
  private since = new Map<string, number>()
  private done = new Set<string>()
  private dwellMs: number
  constructor(dwellMs = 1000) { this.dwellMs = dwellMs }

  update(visible: readonly Qualified[], now: number): Qualified[] {
    const live = new Set(visible.map(v => v.key))
    for (const k of Array.from(this.since.keys())) if (!live.has(k)) this.since.delete(k)
    const out: Qualified[] = []
    for (const v of visible) {
      if (this.done.has(v.key)) continue
      const t0 = this.since.get(v.key)
      if (t0 === undefined) { this.since.set(v.key, now); continue }
      if (now - t0 >= this.dwellMs) { this.done.add(v.key); this.since.delete(v.key); out.push(v) }
    }
    return out
  }

  /** Screen blurred: restart the dwell clocks but keep what was already reported. */
  restart() { this.since.clear() }

  /** Forget everything (pull-to-refresh starts a new scroll). */
  reset() { this.since.clear(); this.done.clear() }
}

/* ---------- accessibility ---------- */

/** "Reel by @sara, 12K views, 0:21" — the one sentence a screen reader gets for a tile. */
export function tileLabel(t: ExploreTile, fmt: (n: number) => string = String): string {
  const who = t.authorHandle ? ` by @${t.authorHandle}` : ''
  const kind = t.contentType === 'REEL' ? 'Reel' : t.isVideo ? 'Video' : t.multi > 1 ? `Album of ${t.multi} photos` : 'Photo'
  const views = t.views > 0 ? `, ${fmt(t.views)} views` : ''
  const dur = t.durationMs ? `, ${formatDuration(t.durationMs)}` : ''
  const alt = t.alt ? `. ${t.alt}` : ''
  return `${kind}${who}${views}${dur}${alt}`
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/* ---------- the featured preview ---------- */

/**
 * Which tile autoplays its muted preview: the first VISIBLE feature tile that has a preview source. One at a time.
 * `visibleBlockIds` come from the list's viewability callback (≥ 60% of the block on screen).
 */
export function pickFeatured(blocks: readonly TileBlock[], visibleBlockIds: readonly string[]): string | null {
  const vis = new Set(visibleBlockIds)
  for (const b of blocks) {
    if (!vis.has(b.id) || !isFeature(b.kind)) continue
    const big = b.tiles[0]
    if (big && big.isVideo && big.previewUrl) return big.key
  }
  return null
}
