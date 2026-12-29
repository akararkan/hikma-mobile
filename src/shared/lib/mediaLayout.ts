/* =========================================================
   resolveMediaLayout — Part D of the Create-flow brief (§6).

   ONE pure function that decides how a post's media is laid out. The composer
   preview, the real feed card, the profile grid and the share card all call it,
   so what the author previews is what followers see.

     · No side effects, no platform code, no randomness.
     · ERASABLE TypeScript (no enums / parameter properties): Node runs it
       directly (`node --test`) and docs/create/mediaLayout.generated.js is the
       plain-JS copy generated from this file (scripts/gen-media-layout-js.mjs).
     · It implements the SERVER'S contract exactly (nibras-backend
       docs/create/CREATE_FLOW.md §7.4). The golden vectors
       (docs/create/layout-vectors.json, authored by an independent port) run
       against this file through an adapter in __tests__/mediaLayout.test.mjs,
       so mobile, web and the Java MediaLayout agree on `frameRatio`, the
       option, the cells and the autoplay choice.
     · All lengths are layout px in the container's space. `visible` is a
       normalised 0..1 window over the SOURCE image.

   The rule (§6.1): show the whole picture, in its true shape. Never stretch,
   never crop by default, never invent detail. Cropping only happens when the
   author chooses FILL (and can reposition it with the focal point).

   Constants (owner defaults of §12): accepted range 3:4 … 1.91:1; PAN above
   2.5:1; max frame height 80 % of the viewport; ≤ 10 items; "same shape" = the
   ratios differ by ≤ 0.01.
   Where this file is a little stricter than the server (never narrower):
     · it narrows a frame — keeping its ratio — instead of letting it exceed
       80 % of the viewport (`frameRatio` is unchanged, only `frameWidth` shrinks);
     · invalid choices the server REJECTS (LAYOUT_INVALID) fall back to a valid
       render here and are listed in `fallbacks`; validateLayoutChoice() gives
       the server's verdict for pre-flight checks in the composer.
   ========================================================= */

export type MediaKind = 'IMAGE' | 'VIDEO'
export type SingleOption = 'FIT' | 'FILL' | 'EXPAND' | 'PAN' | 'SPLIT'
export type LayoutMode = 'CAROUSEL' | 'GRID' | 'MOSAIC'
export type FrameMode = 'FIRST' | 'TALLEST' | 'SQUARE' | 'LANDSCAPE'
/** How GRID / MOSAIC tiles sit (server `layout.arrangement`, additive 2026-12-25). Absent = the automatic arrangement. */
export type TileArrangement = 'COLUMNS' | 'ROWS'
export type CellFit = 'EXACT' | 'FIT' | 'FILL' | 'EXPAND' | 'PAN'

export interface Focal { x: number; y: number }

export interface LayoutItem {
  id?: string
  kind: MediaKind
  /** Pixel size of the stored (display) file. 0 / missing = unknown. */
  width?: number | null
  height?: number | null
  /** EXIF orientation 1..8 when the size is the sensor size (5..8 swap w/h). */
  orientation?: number | null
  /** Per-item display choice (the server's `media[i].fitMode`). */
  fitMode?: string | null
  focal?: Focal | null
  durationMs?: number | null
  animated?: boolean
}

export interface LayoutFeatures {
  /** Offer MOSAIC for 5+ items (default true). */
  mosaic?: boolean
  /** OFFER "Split into slides" in the sheet (Phase 3, default false). A SPLIT choice is always honoured. */
  split?: boolean
}

export interface LayoutOptions {
  /** A lone item's chosen treatment (the server's `options.option`). Overrides item.fitMode. */
  option?: SingleOption | null
  /** Several items: CAROUSEL (default) | GRID (2–4) | MOSAIC (5+). */
  mode?: LayoutMode | 'SINGLE' | null
  frameMode?: FrameMode | null
  /** Visible viewport height in px — the max frame height is 80 % of it. */
  viewportHeight?: number
  features?: LayoutFeatures
  /** Mirror grid / mosaic cell positions for right-to-left. */
  rtl?: boolean
  /** Force two grid items stacked (true) or side by side (false). */
  gridStack?: boolean | null
  /** GRID / MOSAIC tiles: COLUMNS — the first item tall on the leading side, the rest stacked beside it (two: side by
   *  side); ROWS — the first item wide on top, the rest in a row under it (two: one above the other). Null = automatic
   *  (two: by shape; three: one big + two; four or more: 2 x 2). Overrides gridStack. */
  arrangement?: TileArrangement | null
  /** Pixel gap between grid / mosaic tiles (0 for the golden vectors). */
  gap?: number
  maxItems?: number
  minLongEdge?: number
  reelMaxDurationMs?: number
}

export interface Rect { x: number; y: number; width: number; height: number }
export interface Crop { x: number; y: number; w: number; h: number }

export interface LayoutCell {
  index: number
  itemIndex: number
  kind: MediaKind
  /** Cell box inside the frame. */
  rect: Rect
  fit: CellFit
  /** Where the WHOLE source is drawn, relative to the cell (may exceed it: FILL / PAN). */
  image: Rect
  /** Normalised part of the source that is visible in the cell. */
  visible: Crop
  /** A blurred copy of the image (or its dominant colour) fills the empty sides. */
  backdrop: boolean
  ratioKnown: boolean
  /** Below the minimum resolution — warn "may look blurry", never upscale to hide it. */
  tiny: boolean
  /** Mosaic: the "+N" overlay count on the last tile. */
  plus?: number
  /** EXPAND: the image was shortened to the max frame height — show a soft fade + "See full image". */
  fade?: boolean
  pan?: { contentWidth: number; maxOffset: number; initialOffset: number; pages: number }
  slice?: { index: number; count: number; axis: 'x' | 'y' }
}

export interface LayoutResult {
  mode: 'SINGLE' | 'CAROUSEL' | 'GRID' | 'MOSAIC'
  /** GRID / MOSAIC: the arrangement drawn (null = automatic); always null otherwise. */
  arrangement: TileArrangement | null
  /** Single item: the treatment in force ('ORIGINAL' = inside the range). Several items: 'ORIGINAL'. */
  option: 'ORIGINAL' | SingleOption
  /** What the layout sheet should OFFER for a lone item (SPLIT only when features.split). */
  availableOptions: SingleOption[]
  availableLayouts: LayoutMode[]
  frameMode: FrameMode | null
  /** Width ÷ height of the rendered frame — what the server stores as `layout.frameRatio`. */
  frameRatio: number
  frameWidth: number
  frameHeight: number
  cells: LayoutCell[]
  hiddenCount: number
  warnings: { tiny: number[]; unknownSize: number[]; truncatedItems: number }
  fallbacks: string[]
  /** A lone portrait video opens full screen when tapped. */
  expandOnTap: boolean
  /** A lone portrait video that meets the reel limits: suggest sharing it as a Reel. */
  suggestReel: boolean
  /** The single cell allowed to autoplay (first video among the cells), else null. */
  autoplayCell: number | null
}

export const LAYOUT_VERSION = 1

export const LAYOUT_LIMITS = {
  minRatio: 0.75,
  maxRatio: 1.91,
  panRatio: 2.5,
  maxFrameHeightFraction: 0.8,
  maxItems: 10,
  minLongEdge: 480,
  reelMaxDurationMs: 90_000,
  sameShapeEps: 0.01,
  gap: 2,
  referenceWidth: 390,
  referenceViewportHeight: 844,
  ratioEpsilon: 0.0005,
} as const

/* ───────────────────────── helpers ───────────────────────── */

const r3 = (n: number): number => Math.round(n * 1000) / 1000
const r4 = (n: number): number => Math.round(n * 10000) / 10000
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const num = (v: unknown, fallback: number): number => {
  // Number(null) and Number('') are 0 — a missing value must fall back, not become 0.
  if (v === null || v === undefined || v === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}
const unit = (v: unknown): number => clamp(num(v, 0.5), 0, 1)

export interface Measured { width: number; height: number; ratio: number; known: boolean }

/** True display size of an item: orientation applied, unknown → 1:1 flagged. */
export function measureItem(item: LayoutItem | null | undefined): Measured {
  let w = num(item?.width, 0)
  let h = num(item?.height, 0)
  const o = num(item?.orientation, 1)
  if (o >= 5 && o <= 8) { const t = w; w = h; h = t }
  const known = w > 0 && h > 0
  return known
    ? { width: w, height: h, ratio: w / h, known }
    : { width: 1, height: 1, ratio: 1, known: false }
}

export function clampRatio(r: number): number {
  return clamp(r, LAYOUT_LIMITS.minRatio, LAYOUT_LIMITS.maxRatio)
}

export function isInsideRange(r: number): boolean {
  const e = LAYOUT_LIMITS.ratioEpsilon
  return r >= LAYOUT_LIMITS.minRatio - e && r <= LAYOUT_LIMITS.maxRatio + e
}

const isTall = (r: number): boolean => r < LAYOUT_LIMITS.minRatio - LAYOUT_LIMITS.ratioEpsilon
const isVeryWide = (r: number): boolean => r > LAYOUT_LIMITS.panRatio + 1e-9

/** The part of the source a cover-fit cell shows, centred on the focal point and clamped. */
export function cropWindow(ratio: number, frameRatio: number, focal?: Focal | null): Crop {
  let w = 1
  let h = 1
  if (ratio <= frameRatio) h = ratio / frameRatio
  else w = frameRatio / ratio
  const x = clamp(unit(focal?.x) - w / 2, 0, 1 - w)
  const y = clamp(unit(focal?.y) - h / 2, 0, 1 - h)
  return { x: r3(x), y: r3(y), w: r3(w), h: r3(h) }
}

/** Source rect (in cell px) for a cover fit showing `visible`. */
function placeCover(fw: number, fh: number, v: Crop): Rect {
  const width = fw / v.w
  const height = fh / v.h
  return { x: r3(-v.x * width), y: r3(-v.y * height), width: r3(width), height: r3(height) }
}

/** Source rect (in cell px) for a contain fit, centred. */
function placeContain(fw: number, fh: number, ratio: number): Rect {
  let width: number
  let height: number
  if (ratio <= fw / fh) { height = fh; width = fh * ratio } else { width = fw; height = fw / ratio }
  return { x: r3((fw - width) / 2), y: r3((fh - height) / 2), width: r3(width), height: r3(height) }
}

/** A cover-fit cell for a picture of `ratio` in a `width × height` box (profile tiles, thumbnails): what shows + where it sits. */
export function coverCell(ratio: number, width: number, height: number, focal?: Focal | null): { visible: Crop; image: Rect } {
  const visible = cropWindow(ratio, width / Math.max(1e-6, height), focal)
  return { visible, image: placeCover(width, height, visible) }
}

/** A contain-fit rect for a picture of `ratio` in a `width × height` box (the full-view preview). */
export function containRect(ratio: number, width: number, height: number): Rect {
  return placeContain(width, height, ratio > 0 && Number.isFinite(ratio) ? ratio : 1)
}

const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }

/** Frame at `ratio` in a container of width W, never taller than maxH (then narrower — never cropped). */
function frameDims(W: number, ratio: number, maxH: number): { w: number; h: number } {
  const h = W / ratio
  return h > maxH ? { w: maxH * ratio, h: maxH } : { w: W, h }
}

/** How many equal slices cut a tall (or very wide) item into in-range frames (server: ceil(0.75 / r) | ceil(r / 1.91)). */
export function splitCount(ratio: number, maxItems: number = LAYOUT_LIMITS.maxItems): number {
  const { minRatio, maxRatio } = LAYOUT_LIMITS
  const n = ratio < minRatio ? Math.ceil(minRatio / ratio - 1e-9) : Math.ceil(ratio / maxRatio - 1e-9)
  return clamp(n, 2, maxItems)
}

/** Treatments a lone item may use at all (the server's rule). Empty inside the range. */
export function acceptedSingleOptions(m: Measured, video: boolean): SingleOption[] {
  if (isInsideRange(m.ratio)) return []
  const out: SingleOption[] = ['FIT', 'FILL']
  if (!video) {
    if (isTall(m.ratio)) out.push('EXPAND', 'SPLIT')
    else if (isVeryWide(m.ratio)) out.push('PAN', 'SPLIT')
  }
  return out
}

/** What the layout sheet offers: the accepted set, with SPLIT behind the Phase-3 flag. */
export function availableSingleOptions(m: Measured, video: boolean, features: LayoutFeatures = {}): SingleOption[] {
  const out = acceptedSingleOptions(m, video)
  return features.split ? out : out.filter(o => o !== 'SPLIT')
}

interface Norm {
  W: number
  maxH: number
  rtl: boolean
  gap: number
  maxItems: number
  minLongEdge: number
  reelMax: number
  features: { mosaic: boolean; split: boolean }
}

function normalise(options: LayoutOptions | null | undefined, containerWidth: number): Norm {
  const o = options ?? {}
  const w = num(containerWidth, 0)
  const vh = num(o.viewportHeight, 0)
  return {
    W: w > 0 ? w : LAYOUT_LIMITS.referenceWidth,
    maxH: (vh > 0 ? vh : LAYOUT_LIMITS.referenceViewportHeight) * LAYOUT_LIMITS.maxFrameHeightFraction,
    rtl: !!o.rtl,
    gap: Math.max(0, num(o.gap, LAYOUT_LIMITS.gap)),
    maxItems: Math.max(1, Math.floor(num(o.maxItems, LAYOUT_LIMITS.maxItems))),
    minLongEdge: num(o.minLongEdge, LAYOUT_LIMITS.minLongEdge),
    reelMax: num(o.reelMaxDurationMs, LAYOUT_LIMITS.reelMaxDurationMs),
    features: { mosaic: o.features?.mosaic !== false, split: o.features?.split === true },
  }
}

const isTiny = (m: Measured, min: number): boolean => m.known && Math.max(m.width, m.height) < min

function baseCell(index: number, itemIndex: number, item: LayoutItem, m: Measured, n: Norm): LayoutCell {
  return {
    index,
    itemIndex,
    kind: item.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE',
    rect: { x: 0, y: 0, width: 0, height: 0 },
    fit: 'EXACT',
    image: { x: 0, y: 0, width: 0, height: 0 },
    visible: { ...FULL },
    backdrop: false,
    ratioKnown: m.known,
    tiny: isTiny(m, n.minLongEdge),
  }
}

function emptyResult(): LayoutResult {
  return {
    mode: 'SINGLE', arrangement: null, option: 'ORIGINAL', availableOptions: [], availableLayouts: [], frameMode: null,
    frameRatio: 1, frameWidth: 0, frameHeight: 0, cells: [], hiddenCount: 0,
    warnings: { tiny: [], unknownSize: [], truncatedItems: 0 }, fallbacks: [],
    expandOnTap: false, suggestReel: false, autoplayCell: null,
  }
}

function warningsFor(items: LayoutItem[], n: Norm, truncated = 0): LayoutResult['warnings'] {
  const tiny: number[] = []
  const unknownSize: number[] = []
  items.forEach((it, i) => {
    const m = measureItem(it)
    if (!m.known) unknownSize.push(i)
    else if (isTiny(m, n.minLongEdge)) tiny.push(i)
  })
  return { tiny, unknownSize, truncatedItems: truncated }
}

const firstVideo = (cells: LayoutCell[]): number | null => {
  const i = cells.findIndex(c => c.kind === 'VIDEO')
  return i >= 0 ? i : null
}

/* ───────────────────────── single item ───────────────────────── */

function resolveSingle(item: LayoutItem, opts: LayoutOptions, n: Norm): LayoutResult {
  const { W, maxH } = n
  const m = measureItem(item)
  const video = item.kind === 'VIDEO'
  const res = emptyResult()
  res.warnings = warningsFor([item], n)
  const cell = baseCell(0, 0, item, m, n)

  if (isInsideRange(m.ratio)) {
    const f = frameDims(W, m.ratio, maxH)
    cell.rect = { x: 0, y: 0, width: r3(f.w), height: r3(f.h) }
    cell.image = { ...cell.rect }
    res.option = 'ORIGINAL'
    res.frameRatio = r4(m.ratio)
    res.frameWidth = r3(f.w)
    res.frameHeight = r3(f.h)
    res.cells = [cell]
    res.autoplayCell = video ? 0 : null
    return res
  }

  const tall = isTall(m.ratio)
  const accepted = acceptedSingleOptions(m, video)
  res.availableOptions = availableSingleOptions(m, video, n.features)

  const asked = (opts.option ?? (item.fitMode ? String(item.fitMode).toUpperCase() : null)) as SingleOption | null
  let option: SingleOption = 'FIT'
  if (asked && accepted.includes(asked)) option = asked
  else if (asked && asked !== 'FIT') res.fallbacks.push('OPTION_UNAVAILABLE')
  res.option = option

  res.expandOnTap = video && tall
  res.suggestReel = video && tall && num(item.durationMs, 0) > 0 && num(item.durationMs, 0) <= n.reelMax
  res.autoplayCell = video ? 0 : null

  if (option === 'EXPAND') {
    // Frame as tall as the picture wants (full width), never taller than 80 % of the viewport. The WHOLE picture
    // stays visible (contained); when it had to be shortened a soft fade + "See full image" invites the tap.
    const natural = W / m.ratio
    const h = Math.min(natural, maxH)
    cell.fit = 'EXPAND'
    cell.rect = { x: 0, y: 0, width: r3(W), height: r3(h) }
    cell.image = placeContain(W, h, m.ratio)
    cell.backdrop = cell.image.width < W - 0.5
    cell.fade = natural > maxH + 1e-6
    res.frameRatio = r4(W / h)
    res.frameWidth = r3(W)
    res.frameHeight = r3(h)
    res.cells = [cell]
    return res
  }

  if (option === 'PAN') {
    // The widest frame (1.91:1); the picture is scaled to the frame height and scrolls sideways.
    const f = frameDims(W, LAYOUT_LIMITS.maxRatio, maxH)
    const contentWidth = f.h * m.ratio
    const maxOffset = Math.max(0, contentWidth - f.w)
    const initial = clamp(unit(item.focal?.x) * contentWidth - f.w / 2, 0, maxOffset)
    cell.fit = 'PAN'
    cell.rect = { x: 0, y: 0, width: r3(f.w), height: r3(f.h) }
    cell.image = { x: 0, y: 0, width: r3(contentWidth), height: r3(f.h) }
    cell.pan = { contentWidth: r3(contentWidth), maxOffset: r3(maxOffset), initialOffset: r3(initial), pages: Math.max(1, Math.ceil(contentWidth / f.w - 1e-9)) }
    res.frameRatio = r4(f.w / f.h)
    res.frameWidth = r3(f.w)
    res.frameHeight = r3(f.h)
    res.cells = [cell]
    return res
  }

  if (option === 'SPLIT') {
    const count = splitCount(m.ratio, n.maxItems)
    const axis: 'x' | 'y' = tall ? 'y' : 'x'
    const sliceRatio = tall ? count * m.ratio : m.ratio / count
    const f = frameDims(W, sliceRatio, maxH)
    res.mode = 'CAROUSEL'
    res.frameRatio = r4(sliceRatio)
    res.frameWidth = r3(f.w)
    res.frameHeight = r3(f.h)
    res.expandOnTap = false
    res.autoplayCell = null
    res.cells = []
    for (let i = 0; i < count; i++) {
      const c = baseCell(i, 0, item, m, n)
      const v: Crop = axis === 'y'
        ? { x: 0, y: r3(i / count), w: 1, h: r3(1 / count) }
        : { x: r3(i / count), y: 0, w: r3(1 / count), h: 1 }
      c.rect = { x: 0, y: 0, width: r3(f.w), height: r3(f.h) }
      c.visible = v
      c.image = placeCover(f.w, f.h, v)
      c.slice = { index: i, count, axis }
      res.cells.push(c)
    }
    return res
  }

  // FIT or FILL inside the clamped frame (0.75 for tall, 1.91 for wide)
  const frameRatio = clampRatio(m.ratio)
  const f = frameDims(W, frameRatio, maxH)
  cell.rect = { x: 0, y: 0, width: r3(f.w), height: r3(f.h) }
  if (option === 'FILL') {
    cell.fit = 'FILL'
    cell.visible = cropWindow(m.ratio, f.w / f.h, item.focal)
    cell.image = placeCover(f.w, f.h, cell.visible)
  } else {
    cell.fit = 'FIT'
    cell.backdrop = true
    cell.image = placeContain(f.w, f.h, m.ratio)
  }
  res.frameRatio = r4(frameRatio)
  res.frameWidth = r3(f.w)
  res.frameHeight = r3(f.h)
  res.cells = [cell]
  return res
}

/* ───────────────────────── several items ───────────────────────── */

function layoutsFor(count: number, mosaic: boolean): LayoutMode[] {
  if (count < 2) return []
  if (count <= 4) return ['CAROUSEL', 'GRID']
  return mosaic ? ['CAROUSEL', 'MOSAIC'] : ['CAROUSEL']
}

function resolveCarousel(shown: LayoutItem[], opts: LayoutOptions, n: Norm, res: LayoutResult): void {
  const ms = shown.map(measureItem)
  const mode: FrameMode = (opts.frameMode as FrameMode) || 'FIRST'
  let raw: number
  if (mode === 'TALLEST') raw = Math.min(...ms.map(m => m.ratio))
  else if (mode === 'SQUARE') raw = 1
  else if (mode === 'LANDSCAPE') raw = LAYOUT_LIMITS.maxRatio
  else raw = ms[0]!.ratio
  const frameRatio = clampRatio(raw)
  const f = frameDims(n.W, frameRatio, n.maxH)
  res.mode = 'CAROUSEL'
  res.frameMode = mode === 'TALLEST' || mode === 'SQUARE' || mode === 'LANDSCAPE' ? mode : 'FIRST'
  res.frameRatio = r4(frameRatio)
  res.frameWidth = r3(f.w)
  res.frameHeight = r3(f.h)
  res.cells = shown.map((it, i) => {
    const m = ms[i]!
    const c = baseCell(i, i, it, m, n)
    c.rect = { x: 0, y: 0, width: r3(f.w), height: r3(f.h) }
    if (Math.abs(m.ratio - frameRatio) <= LAYOUT_LIMITS.sameShapeEps) {
      c.fit = 'EXACT'
      c.image = { ...c.rect }
    } else if (String(it.fitMode || '').toUpperCase() === 'FILL') {
      c.fit = 'FILL'
      c.visible = cropWindow(m.ratio, f.w / f.h, it.focal)
      c.image = placeCover(f.w, f.h, c.visible)
    } else {
      c.fit = 'FIT'
      c.backdrop = true
      c.image = placeContain(f.w, f.h, m.ratio)
    }
    return c
  })
  res.autoplayCell = firstVideo(res.cells)
}

const THIRD = 1 / 3
const TWO_THIRDS = 2 / 3

/** Unit-square tile positions [x, y, w, h] (0..1 of a 1:1 frame) — the server's grid table, plus the author's
 *  COLUMNS / ROWS arrangements (the first item is the big one; the rest share the remaining band). */
function tileRects(count: number, stack: boolean, arrangement: TileArrangement | null = null): [number, number, number, number][] {
  if (count === 2) {
    const rows = arrangement === 'ROWS' ? true : arrangement === 'COLUMNS' ? false : stack
    return rows ? [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] : [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]]
  }
  if (count === 3) {
    return arrangement === 'ROWS'
      ? [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]
      : [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]
  }
  if (arrangement === 'COLUMNS') {
    return [[0, 0, TWO_THIRDS, 1], [TWO_THIRDS, 0, THIRD, THIRD], [TWO_THIRDS, THIRD, THIRD, THIRD], [TWO_THIRDS, TWO_THIRDS, THIRD, THIRD]]
  }
  if (arrangement === 'ROWS') {
    return [[0, 0, 1, TWO_THIRDS], [0, TWO_THIRDS, THIRD, THIRD], [THIRD, TWO_THIRDS, THIRD, THIRD], [TWO_THIRDS, TWO_THIRDS, THIRD, THIRD]]
  }
  return [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]
}

function resolveTiles(shown: LayoutItem[], mode: 'GRID' | 'MOSAIC', opts: LayoutOptions, n: Norm, res: LayoutResult): void {
  const ms = shown.map(measureItem)
  const count = Math.min(shown.length, 4)
  const stack = count === 2
    ? (typeof opts.gridStack === 'boolean' ? opts.gridStack : ms[0]!.ratio >= 1 && ms[1]!.ratio >= 1)
    : false
  const W = Math.min(n.W, n.maxH)           // the grid frame is square; never taller than 80 % of the viewport
  const g = n.gap
  const arrangement = opts.arrangement === 'COLUMNS' || opts.arrangement === 'ROWS' ? opts.arrangement : null
  const norm = tileRects(count, stack, arrangement)

  res.mode = mode
  res.arrangement = arrangement
  res.frameWidth = r3(W)
  res.frameHeight = r3(W)
  res.frameRatio = 1
  res.cells = norm.map((t, i) => {
    const it = shown[i]!
    const m = ms[i]!
    const [nx, ny, nw, nh] = t
    // half a gap off every inner edge so tiles never touch
    const x0 = nx * W + (nx > 0 ? g / 2 : 0)
    const x1 = (nx + nw) * W - (nx + nw < 1 ? g / 2 : 0)
    const y0 = ny * W + (ny > 0 ? g / 2 : 0)
    const y1 = (ny + nh) * W - (ny + nh < 1 ? g / 2 : 0)
    const rect: Rect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    const c = baseCell(i, i, it, m, n)
    c.rect = { x: r3(n.rtl ? W - rect.x - rect.width : rect.x), y: r3(rect.y), width: r3(rect.width), height: r3(rect.height) }
    c.fit = 'FILL'
    c.visible = cropWindow(m.ratio, rect.width / rect.height, it.focal)
    c.image = placeCover(rect.width, rect.height, c.visible)
    return c
  })
  if (mode === 'MOSAIC') {
    const plus = shown.length - 4
    if (plus > 0) res.cells[3]!.plus = plus
    res.hiddenCount = Math.max(0, plus)
  }
  res.autoplayCell = firstVideo(res.cells)
}

/* ───────────────────────── entry point ───────────────────────── */

export function resolveMediaLayout(
  items: LayoutItem[] | null | undefined,
  options?: LayoutOptions | null,
  containerWidth?: number,
): LayoutResult {
  const list = Array.isArray(items) ? items.filter(Boolean) : []
  const n = normalise(options, containerWidth ?? 0)
  const opts = options ?? {}
  if (list.length === 0) return emptyResult()

  if (list.length === 1) return resolveSingle(list[0]!, opts, n)

  const shown = list.slice(0, n.maxItems)
  const res = emptyResult()
  res.warnings = warningsFor(shown, n, list.length - shown.length)
  res.availableLayouts = layoutsFor(shown.length, n.features.mosaic)

  const asked = (opts.mode as LayoutMode) || 'CAROUSEL'
  let layout: LayoutMode = 'CAROUSEL'
  if (res.availableLayouts.includes(asked)) layout = asked
  else if (asked === 'GRID' && res.availableLayouts.includes('MOSAIC')) { layout = 'MOSAIC'; res.fallbacks.push('LAYOUT_ADJUSTED') }
  else if (asked === 'MOSAIC' && res.availableLayouts.includes('GRID')) { layout = 'GRID'; res.fallbacks.push('LAYOUT_ADJUSTED') }
  else if (asked !== 'CAROUSEL') res.fallbacks.push('LAYOUT_ADJUSTED')

  if (layout === 'CAROUSEL') resolveCarousel(shown, opts, n, res)
  else resolveTiles(shown, layout, opts, n, res)
  return res
}

/* ───────────────────── pre-flight validation ─────────────────────
   The server answers a bad choice with 422 LAYOUT_INVALID. The composer asks
   first, so it never offers (or sends) what the server would refuse. */

export interface LayoutVerdict { code: 'LAYOUT_INVALID'; reason: string }

export function validateLayoutChoice(
  items: LayoutItem[] | null | undefined,
  options?: Pick<LayoutOptions, 'option' | 'mode'> | null,
): LayoutVerdict | null {
  const list = Array.isArray(items) ? items.filter(Boolean) : []
  const bad = (reason: string): LayoutVerdict => ({ code: 'LAYOUT_INVALID', reason })
  if (list.some(it => !(num(it.width, 0) > 0 && num(it.height, 0) > 0))) return bad('ITEM_SIZE_MISSING')
  const mode = options?.mode ?? null
  if (mode === 'SINGLE' && list.length !== 1) return bad('SINGLE_NEEDS_ONE_ITEM')
  if (list.length === 1) {
    const it = list[0]!
    const opt = options?.option ?? null
    if (opt && opt !== 'FIT' && opt !== 'FILL' && !acceptedSingleOptions(measureItem(it), it.kind === 'VIDEO').includes(opt)) {
      return bad(`${opt}_NOT_OFFERED`)
    }
    if (mode === 'GRID' || mode === 'MOSAIC') return bad(`${mode}_NEEDS_SEVERAL_ITEMS`)
    return null
  }
  if (mode === 'GRID' && (list.length < 2 || list.length > 4)) return bad('GRID_NEEDS_2_TO_4_ITEMS')
  if (mode === 'MOSAIC' && list.length < 5) return bad('MOSAIC_NEEDS_5_OR_MORE_ITEMS')
  return null
}

/* ───────────────────── carousel and gesture math ─────────────────────
   RN's horizontal ScrollView keeps offset 0 at the LEADING edge on native
   RTL, but web scrollers measure from the physical left. `mirrored` says the
   caller's offsets run opposite to reading order (item 0 sits at the far right). */

export function pageIndexFromOffset(offsetX: number, pageWidth: number, count: number, mirrored = false): number {
  if (!(pageWidth > 0) || count <= 0) return 0
  const raw = Math.round(num(offsetX, 0) / pageWidth)
  const idx = clamp(raw, 0, count - 1)
  return mirrored ? count - 1 - idx : idx
}

export function pageOffsetForIndex(index: number, pageWidth: number, count: number, mirrored = false): number {
  const i = clamp(Math.floor(num(index, 0)), 0, Math.max(0, count - 1))
  return (mirrored ? count - 1 - i : i) * pageWidth
}

/** Pan scroller: the visible indicator position 0..1 for an offset. */
export function panProgress(offset: number, maxOffset: number): number {
  return maxOffset > 0 ? clamp(num(offset, 0) / maxOffset, 0, 1) : 0
}

/** Keep a focal point inside 0..1 (dragging the reposition handle). */
export function clampFocal(f: Partial<Focal> | null | undefined): Focal {
  return { x: r3(unit(f?.x)), y: r3(unit(f?.y)) }
}

/** New focal point after dragging the image by (dx, dy) px inside a FILL cell. */
export function focalAfterDrag(
  visible: Crop,
  cell: { width: number; height: number },
  dx: number,
  dy: number,
): Focal {
  const imgW = cell.width / visible.w
  const imgH = cell.height / visible.h
  // dragging right reveals the left side: the window moves the opposite way
  const nx = visible.w < 1 ? visible.x - dx / imgW : visible.x
  const ny = visible.h < 1 ? visible.y - dy / imgH : visible.y
  const cx = clamp(nx, 0, 1 - visible.w) + visible.w / 2
  const cy = clamp(ny, 0, 1 - visible.h) + visible.h / 2
  return clampFocal({ x: cx, y: cy })
}
