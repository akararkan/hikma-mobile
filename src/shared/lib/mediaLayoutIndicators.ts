/* =========================================================
   Every media layout declares how it tells the viewer "there is more"
   (media viewer brief §6, decisions 2 and 4).

   · swipe layouts (one item at a time) → page DOTS, drawn from the media
     COUNT so they are there at first paint;
   · grid / collage layouts (every tile visible at once) → "+N" on the last
     visible tile when more exist, plus a small multi-media icon — dots would
     be misleading because nothing swipes;
   · a single item → nothing.
   The table is a Record over the renderer's own mode type: a new mode that
   does not declare its indicator does not compile, and the test walks the
   real layout function over every shape to prove each mode it returns is
   declared here.
   ========================================================= */
import type { LayoutResult } from './mediaLayout.ts'
import { shouldShowDots } from './mediaIndicator.ts'

export type MediaIndicatorKind = 'dots' | 'plusN' | 'counter' | 'none'

/** The renderers' layout kinds: MediaLayoutView's modes plus the album pagers that predate layouts. */
export type MediaLayoutKind = LayoutResult['mode'] | 'ALBUM_CAROUSEL'

export const LAYOUT_INDICATORS: Readonly<Record<MediaLayoutKind, MediaIndicatorKind>> = {
  SINGLE: 'none',
  CAROUSEL: 'dots',          // SLIDES, and SPLIT (slices of one picture)
  GRID: 'plusN',             // COLUMNS / ROWS / GRID tiles, 2–4 items
  MOSAIC: 'plusN',           // 5+ items: four tiles, "+N" on the last
  ALBUM_CAROUSEL: 'dots',    // PostMedia's in-card pager, the post screen's pager
}

/** The indicator a layout declared; throws for a layout that declared none (a programming error, caught by tests). */
export function indicatorFor(kind: string): MediaIndicatorKind {
  const k = LAYOUT_INDICATORS[kind as MediaLayoutKind]
  if (!k) throw new Error(`media layout "${kind}" declares no indicator`)
  return k
}

/** The "2/5" chip at the media's top end: only for long albums (decision 4). */
export const COUNTER_CHIP_MIN = 5

export function showCounterChip(count: number): boolean {
  return shouldShowDots(count) && count >= COUNTER_CHIP_MIN
}

/** "+N" for a grid that shows `visible` tiles of `count` items; 0 when every item is on screen. */
export function hiddenCount(count: number, visible: number): number {
  if (!Number.isInteger(count) || !Number.isInteger(visible) || visible < 1) return 0
  return Math.max(0, count - visible)
}
