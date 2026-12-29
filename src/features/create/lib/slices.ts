/* =========================================================
   slices — cut a very tall (or very wide) picture into equal slides.

   The composer offers this for a lone IMAGE outside the accepted 3:4 … 1.91:1
   range (create-flow brief §6.3 "Split into slides"). The author sees the cut
   lines over the picture, confirms, and the one item becomes N items, each
   inside the range, so the post is a plain carousel.

   Pure: plans the crop rectangles in SOURCE pixels. The expo-image-manipulator
   calls live in services/sliceImage.ts. ERASABLE TypeScript (no enums).
   ========================================================= */
import { LAYOUT_LIMITS, isInsideRange, splitCount } from '../../../shared/lib/mediaLayout.ts'

export interface SliceRect { index: number; originX: number; originY: number; width: number; height: number }
export interface SlicePlan {
  /** 'y' = a tall picture cut into horizontal bands (top → bottom); 'x' = a wide picture cut into columns (start → end). */
  axis: 'x' | 'y'
  count: number
  rects: SliceRect[]
  /** Width ÷ height of every slice (all but possibly the last differ by < 1 px of rounding). */
  sliceRatio: number
  /** Every slice lands inside the accepted range. */
  inRange: boolean
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** Can this picture be cut into slides at all? Needs known pixel size, outside the range, and room in the post. */
export function canSplit(width: unknown, height: unknown, opts: { itemsInPost?: number; maxItems?: number; isImage?: boolean } = {}): boolean {
  if (opts.isImage === false) return false
  if (!finite(width) || !finite(height)) return false
  if (isInsideRange(width / height)) return false
  const max = opts.maxItems ?? LAYOUT_LIMITS.maxItems
  const others = Math.max(0, (opts.itemsInPost ?? 1) - 1)             // the item being cut is replaced
  return others + 2 <= max                                             // at least two slides must fit
}

/** The largest number of slides that still fits in the post. */
export function maxSlides(itemsInPost: number, maxItems: number = LAYOUT_LIMITS.maxItems): number {
  return Math.max(0, maxItems - Math.max(0, itemsInPost - 1))
}

/** Plan the cut. `count` defaults to the number that makes every slice land inside the range (clamped to what fits). */
export function planSlices(width: number, height: number, opts: { count?: number; itemsInPost?: number; maxItems?: number } = {}): SlicePlan | null {
  if (!finite(width) || !finite(height)) return null
  const W = Math.round(width)
  const H = Math.round(height)
  const room = maxSlides(opts.itemsInPost ?? 1, opts.maxItems)
  if (room < 2) return null
  const ratio = W / H
  const axis: 'x' | 'y' = ratio < 1 ? 'y' : 'x'
  const wanted = opts.count != null ? Math.round(opts.count) : splitCount(ratio, room)
  const count = Math.min(Math.max(2, wanted), room)
  const total = axis === 'y' ? H : W
  const rects: SliceRect[] = []
  for (let i = 0; i < count; i++) {
    const start = Math.round((total * i) / count)
    const end = Math.round((total * (i + 1)) / count)
    const size = Math.max(1, end - start)
    rects.push(axis === 'y'
      ? { index: i, originX: 0, originY: start, width: W, height: size }
      : { index: i, originX: start, originY: 0, width: size, height: H })
  }
  const sliceRatio = axis === 'y' ? W / (H / count) : (W / count) / H
  return { axis, count, rects, sliceRatio, inRange: isInsideRange(sliceRatio) }
}

/** Cut lines as 0..1 fractions along the cut axis (the overlay draws these over the preview). */
export function cutFractions(plan: SlicePlan): number[] {
  const out: number[] = []
  for (let i = 1; i < plan.count; i++) out.push(i / plan.count)
  return out
}
