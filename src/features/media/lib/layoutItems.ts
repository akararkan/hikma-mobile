/* =========================================================
   layoutItems — the glue between what the API / composer holds (FeedMedia-shaped
   media) and the pure layout function (src/shared/lib/mediaLayout.ts).

   Pure and unit-tested. It owns three things:
     · toLayoutItem(s)      media → the function's input;
     · the author's CHOICE   (mode / frame mode / per-item fit + focal) and how it
                             becomes function options and the publish payload;
     · variantUseFor()       which image rendition a cell of a given pixel width needs.
   ========================================================= */
/* Relative + explicit `.ts`: this module is unit-tested under plain Node (no `@/` alias, no bundler). */
import {
  type LayoutItem, type LayoutMode, type FrameMode, type LayoutOptions, type SingleOption, type Focal, type TileArrangement,
  clampFocal, measureItem, acceptedSingleOptions, cropWindow,
} from '../../../shared/lib/mediaLayout.ts'

export interface LayoutMediaItem {
  type?: string
  url?: string
  poster?: string | null
  variants?: Record<string, string> | null
  thumbhash?: string | null
  blurhash?: string | null
  dominantColor?: string | null
  width?: number | null
  height?: number | null
  aspectRatio?: number | null
  fitMode?: string | null
  focal?: Focal | null
  alt?: string | null
  durationMs?: number | null
  durationSeconds?: number | null
  orientation?: number | null
  withheld?: boolean
  assetId?: string | null
  label?: string
  /** May it open full screen? The server's per-item `approved` / `pending` / `rejected` (media viewer brief). */
  status?: string | null
}

/** What the server stores per item: only these four travel (SPLIT is materialised as separate slides). */
export type StoredFit = 'FIT' | 'FILL' | 'EXPAND' | 'PAN'
export const STORED_FITS: readonly StoredFit[] = ['FIT', 'FILL', 'EXPAND', 'PAN']

export function toLayoutItem(m: LayoutMediaItem): LayoutItem {
  let w = m.width ?? null
  let h = m.height ?? null
  // The server sends aspectRatio even when only one side is known.
  if ((!w || !h) && m.aspectRatio && m.aspectRatio > 0) { w = Math.round(m.aspectRatio * 1000); h = 1000 }
  return {
    kind: m.type === 'VIDEO' ? 'VIDEO' : 'IMAGE',
    width: w,
    height: h,
    orientation: m.orientation ?? null,
    fitMode: m.fitMode ?? null,
    focal: m.focal ?? null,
    durationMs: m.durationMs ?? (m.durationSeconds ? Math.round(m.durationSeconds * 1000) : null),
  }
}

export const toLayoutItems = (media: readonly LayoutMediaItem[] | null | undefined): LayoutItem[] =>
  (media || []).map(toLayoutItem)

/** The server's `layout.arrangement` → a known arrangement, or null (automatic). */
export function arrangementOf(raw: unknown): TileArrangement | null {
  const a = String(raw || '').toUpperCase()
  return a === 'COLUMNS' || a === 'ROWS' ? a : null
}

/** The server's `layout` block → function options (the single-item option rides on item.fitMode). */
export function optionsFromServer(
  layout: { mode?: string | null; frameMode?: string | null; arrangement?: string | null } | null | undefined,
): LayoutOptions {
  const mode = String(layout?.mode || '').toUpperCase()
  const frame = String(layout?.frameMode || '').toUpperCase()
  const arrangement = arrangementOf(layout?.arrangement)
  return {
    mode: mode === 'GRID' || mode === 'MOSAIC' || mode === 'CAROUSEL' ? (mode as LayoutMode) : null,
    frameMode: frame === 'TALLEST' || frame === 'SQUARE' || frame === 'LANDSCAPE' || frame === 'FIRST' ? (frame as FrameMode) : null,
    ...(arrangement ? { arrangement } : null),
  }
}

/* ───────────── the author's choice (composer) ───────────── */

export interface ItemChoice { fitMode: StoredFit | 'SPLIT'; focal: Focal }
export interface LayoutChoice {
  mode: 'SINGLE' | LayoutMode
  frameMode: FrameMode
  items: ItemChoice[]
  /** GRID / MOSAIC tiles: COLUMNS | ROWS, or null = automatic. */
  arrangement?: TileArrangement | null
}

const isStored = (v: unknown): v is StoredFit => STORED_FITS.includes(v as StoredFit)

/** Start from what the post already says (edit), else the defaults: Carousel / FIRST / Fit with a centred focal point. */
export function initialChoice(
  media: readonly LayoutMediaItem[],
  layout?: { mode?: string | null; frameMode?: string | null; arrangement?: string | null } | null,
): LayoutChoice {
  const o = optionsFromServer(layout)
  const n = media.length
  return {
    mode: n <= 1 ? 'SINGLE' : (o.mode as LayoutMode) || 'CAROUSEL',
    frameMode: (o.frameMode as FrameMode) || 'FIRST',
    arrangement: o.arrangement ?? null,
    items: media.map(m => ({
      fitMode: isStored(String(m.fitMode || '').toUpperCase()) ? (String(m.fitMode).toUpperCase() as StoredFit) : 'FIT',
      focal: clampFocal(m.focal),
    })),
  }
}

/** Keep the choice valid as items are added / removed / reordered (§8.11, §8.12). */
export function reconcileChoice(choice: LayoutChoice, media: readonly LayoutMediaItem[]): LayoutChoice {
  const n = media.length
  const items = media.map((_, i) => choice.items[i] ?? { fitMode: 'FIT' as StoredFit, focal: clampFocal(null) })
  let mode = choice.mode
  if (n <= 1) mode = 'SINGLE'
  else if (mode === 'SINGLE') mode = 'CAROUSEL'
  else if (mode === 'GRID' && n > 4) mode = 'MOSAIC'
  else if (mode === 'MOSAIC' && n < 5) mode = 'GRID'
  return { ...choice, mode, items }
}

/** Per-item treatments are only kept when they still make sense for that item. */
export function sanitizeFits(choice: LayoutChoice, media: readonly LayoutMediaItem[]): LayoutChoice {
  const multi = media.length > 1
  const items = choice.items.map((c, i) => {
    const li = toLayoutItem(media[i] || {})
    const ok = multi
      ? c.fitMode === 'FILL' ? 'FILL' : 'FIT'
      : (acceptedSingleOptions(measureItem(li), li.kind === 'VIDEO') as string[]).includes(c.fitMode) ? c.fitMode : 'FIT'
    return { ...c, fitMode: ok as ItemChoice['fitMode'] }
  })
  return { ...choice, items }
}

/** The tile arrangement a choice asks for: only for several items in GRID / MOSAIC, else null. */
export function tileArrangement(choice: LayoutChoice): TileArrangement | null {
  if (choice.items.length < 2 || (choice.mode !== 'GRID' && choice.mode !== 'MOSAIC')) return null
  return arrangementOf(choice.arrangement)
}

/** Choice → options for resolveMediaLayout (the preview and the feed call the same function). */
export function choiceToOptions(choice: LayoutChoice, extra: Partial<LayoutOptions> = {}): LayoutOptions {
  const single = choice.items.length === 1
  return {
    ...extra,
    mode: single ? 'SINGLE' : choice.mode === 'SINGLE' ? 'CAROUSEL' : choice.mode,
    frameMode: choice.frameMode,
    option: single ? (choice.items[0]!.fitMode as SingleOption) : null,
    ...(tileArrangement(choice) ? { arrangement: tileArrangement(choice) } : null),
  }
}

/** The items the function sees, with the author's fit and focal applied. */
export function applyChoice(media: readonly LayoutMediaItem[], choice: LayoutChoice): LayoutItem[] {
  return media.map((m, i) => ({
    ...toLayoutItem(m),
    fitMode: choice.items[i]?.fitMode ?? m.fitMode ?? null,
    focal: choice.items[i]?.focal ?? m.focal ?? null,
  }))
}

/** Publish-job / PATCH body pieces (CREATE_FLOW.md §2.3, §7.3). SPLIT is never stored: slides become items. */
export function publishLayout(choice: LayoutChoice): {
  layout: { mode: 'SINGLE' | LayoutMode; frameMode: FrameMode; arrangement?: TileArrangement }
  items: { fitMode: StoredFit; focal: Focal }[]
} {
  const mode = choice.items.length <= 1 ? 'SINGLE' : choice.mode === 'SINGLE' ? 'CAROUSEL' : choice.mode
  const arrangement = tileArrangement(choice)
  return {
    /* The arrangement travels only when the author chose one for grid / mosaic tiles (absent = keep / automatic). */
    layout: { mode, frameMode: choice.frameMode, ...(arrangement ? { arrangement } : null) },
    items: choice.items.map(c => ({ fitMode: isStored(c.fitMode) ? c.fitMode : 'FIT', focal: clampFocal(c.focal) })),
  }
}

/** True when the author's choice differs from the defaults (drives the Reset button). */
export function isCustomised(choice: LayoutChoice, media: readonly LayoutMediaItem[]): boolean {
  const base = initialChoice(media, null)
  if (choice.mode !== base.mode || choice.frameMode !== base.frameMode) return true
  if (arrangementOf(choice.arrangement) !== arrangementOf(base.arrangement)) return true
  return choice.items.some((c, i) => {
    const b = base.items[i]
    return !b || c.fitMode !== b.fitMode || Math.abs(c.focal.x - b.focal.x) > 0.001 || Math.abs(c.focal.y - b.focal.y) > 0.001
  })
}

/** Move an item (long-press drag in the edit step); the cover is simply position 0. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = list.slice()
  if (from < 0 || from >= out.length) return out
  const t = Math.max(0, Math.min(out.length - 1, to))
  const [it] = out.splice(from, 1)
  out.splice(t, 0, it!)
  return out
}

/* ───────────── which rendition ───────────── */

export type CellUse = 'thumb' | 'feed' | 'large' | 'full'

/** A cell `pixelWidth` device pixels wide needs this rendition (never a bigger file than it can show). */
export function variantUseFor(pixelWidth: number): CellUse {
  if (!(pixelWidth > 0)) return 'feed'
  if (pixelWidth <= 300) return 'thumb'     // thumb is 150 px; @2x (300) on dense screens
  if (pixelWidth <= 640) return 'feed'      // medium
  if (pixelWidth <= 1080) return 'large'    // large
  return 'full'
}

/** Accessibility label of a cell: the author's alt text, else a plain "Photo 2 of 5". */
export function cellLabel(m: LayoutMediaItem, index: number, total: number, words: { photo: string; video: string; of: string }): string {
  if (m.alt) return m.alt
  const kind = m.type === 'VIDEO' ? words.video : words.photo
  return total > 1 ? `${kind} ${index + 1} ${words.of} ${total}` : kind
}

/**
 * Where a cover-fit tile should anchor so the author's focal point stays in view — as the CSS-style
 * `object-position` percentages expo-image's `contentPosition` takes. Null when nothing is known
 * (centre crop, the old behaviour). Only the TILE is cropped; the post itself never is.
 */
export function tilePosition(
  media: Pick<LayoutMediaItem, 'width' | 'height' | 'aspectRatio' | 'focal'> | null | undefined,
  tileWidth: number,
  tileHeight: number,
): { left: string; top: string } | null {
  if (!media || !media.focal || !(tileWidth > 0) || !(tileHeight > 0)) return null
  const m = measureItem(toLayoutItem(media as LayoutMediaItem))
  if (!m.known) return null
  const v = cropWindow(m.ratio, tileWidth / tileHeight, media.focal)
  const px = v.w < 1 ? v.x / (1 - v.w) : 0.5
  const py = v.h < 1 ? v.y / (1 - v.h) : 0.5
  const pct = (n: number) => `${Math.round(Math.min(1, Math.max(0, n)) * 1000) / 10}%`
  return { left: pct(px), top: pct(py) }
}
