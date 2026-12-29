/* =========================================================
   zoomMath — the pure maths behind the full-screen media viewer
   (create-flow brief §6.7): pinch to zoom up to 4×, double-tap toggles,
   drag to pan while zoomed, swipe down to dismiss when NOT zoomed, and at
   most N decoded full-size images alive at once.

   Everything is in px, relative to the viewport CENTRE, so a transform of
   {scale, x, y} applied with the picture centred is exactly what the
   gesture handlers produce. ERASABLE TypeScript, unit-tested.
   ========================================================= */

export const MAX_ZOOM = 4
export const MIN_ZOOM = 1
export const DOUBLE_TAP_ZOOM = 2.5
export const DECODE_WINDOW = 3

export interface Size { width: number; height: number }
export interface Point { x: number; y: number }
export interface Transform { scale: number; x: number; y: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const fin = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)

export function clampScale(s: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  return clamp(fin(s, 1), min, max)
}

/** The picture fitted (contain) into the viewport at scale 1 — never upscaled past the viewport. */
export function fitContent(viewport: Size, ratio: number): Size {
  const r = ratio > 0 && Number.isFinite(ratio) ? ratio : 1
  const vw = Math.max(0, fin(viewport.width, 0))
  const vh = Math.max(0, fin(viewport.height, 0))
  if (vw <= 0 || vh <= 0) return { width: 0, height: 0 }
  return r <= vw / vh ? { width: vh * r, height: vh } : { width: vw, height: vw / r }
}

/** How far the picture may move from the centre at `scale` (0 when it still fits). */
export function maxTranslate(scale: number, content: Size, viewport: Size): Point {
  const s = clampScale(scale)
  return {
    x: Math.max(0, (content.width * s - viewport.width) / 2),
    y: Math.max(0, (content.height * s - viewport.height) / 2),
  }
}

/** Keep a translation inside the picture's reach. */
export function clampTranslate(scale: number, t: Point, content: Size, viewport: Size): Point {
  const m = maxTranslate(scale, content, viewport)
  // `+ 0` turns a -0 (clamp against a zero reach) into 0
  return { x: clamp(fin(t.x, 0), -m.x, m.x) + 0, y: clamp(fin(t.y, 0), -m.y, m.y) + 0 }
}

/**
 * Pinch: new transform that keeps the point under the fingers fixed.
 * `focal` is relative to the viewport centre.
 */
export function pinchTransform(start: Transform, factor: number, focal: Point, content: Size, viewport: Size): Transform {
  const scale = clampScale(start.scale * fin(factor, 1))
  const k = scale / start.scale
  const raw = { x: focal.x - (focal.x - start.x) * k, y: focal.y - (focal.y - start.y) * k }
  const t = clampTranslate(scale, raw, content, viewport)
  return { scale, x: t.x, y: t.y }
}

/** Double-tap: zoomed in → back to 1; at 1 → DOUBLE_TAP_ZOOM around the tap point. */
export function doubleTapTransform(cur: Transform, tap: Point, content: Size, viewport: Size): Transform {
  if (cur.scale > MIN_ZOOM + 0.01) return { scale: 1, x: 0, y: 0 }
  const scale = DOUBLE_TAP_ZOOM
  const raw = { x: tap.x - tap.x * scale, y: tap.y - tap.y * scale }
  const t = clampTranslate(scale, raw, content, viewport)
  return { scale, x: t.x, y: t.y }
}

export const isZoomed = (scale: number): boolean => scale > MIN_ZOOM + 0.01

/** Swipe down closes the viewer ONLY when the picture is not zoomed. */
export function shouldDismiss(dy: number, vy: number, scale: number, height: number): boolean {
  if (isZoomed(scale)) return false
  const threshold = Math.max(80, height * 0.15)
  return dy > threshold || (dy > 24 && vy > 900)
}

/** 0..1 for the backdrop fade and the picture's shrink while it is dragged down. */
export function dismissProgress(dy: number, height: number): number {
  if (!(height > 0)) return 0
  return clamp(fin(dy, 0) / (height * 0.5), 0, 1)
}

/** Indices whose full-size image may stay decoded: the current one and its neighbours, at most `max` (default 3). */
export function decodeWindow(index: number, count: number, max = DECODE_WINDOW): number[] {
  if (count <= 0 || max <= 0) return []
  const i = clamp(Math.floor(fin(index, 0)), 0, count - 1)
  const radius = Math.floor((max - 1) / 2)
  const out: number[] = []
  for (let k = i - radius; k <= i + radius; k++) if (k >= 0 && k < count) out.push(k)
  if (max % 2 === 0 && i + radius + 1 < count) out.push(i + radius + 1)   // an even budget leans forward
  return out
}

/** A horizontal swipe in a zoomed picture pans; at 1× it pages — only hand the gesture to the pager at 1×. */
export const pagerOwnsGesture = (scale: number): boolean => !isZoomed(scale)

/* ---------------------------------------------------------
   Grow-from-card: the viewer opens FROM the card that was tapped and shrinks back into it on close.
   `growStart` gives the transform the viewer's body starts from (translate its centre onto the card's centre, scale
   it to the card's width); the animation then lerps it to identity with `1 - progress`. Computed on the JS thread
   and captured as plain numbers, so the animated style needs no worklet helpers. Window coordinates (pixels).
   --------------------------------------------------------- */
export interface WindowRect { x: number; y: number; width: number; height: number }

export function growStart(origin: WindowRect | null | undefined, win: Size): { x: number; y: number; scale: number } | null {
  if (!origin) return null
  const { x, y, width, height } = origin
  if (![x, y, width, height, win.width, win.height].every(n => Number.isFinite(n))) return null
  if (width <= 1 || height <= 1 || win.width <= 0 || win.height <= 0) return null
  // a card that already fills the window has nothing to grow from
  if (width >= win.width * 0.98 && height >= win.height * 0.98) return null
  return {
    x: x + width / 2 - win.width / 2,
    y: y + height / 2 - win.height / 2,
    scale: clamp(width / win.width, 0.08, 1),
  }
}
