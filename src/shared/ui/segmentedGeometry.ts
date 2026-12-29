/* =========================================================
   SegmentedControl thumb geometry — pure, testable.

   WHY THIS EXISTS
   The Oxford-blue "active pill" of the SegmentedControl used to be drawn by three Reanimated
   shared values (x, width, opacity) that the JS thread wrote from `onLayout`. On the Android
   dev build the pill was NEVER painted (the selected label — white on-accent ink — sat on the
   light track, i.e. an invisible active tab) because the whole thing depended on three
   JS-thread → UI-thread writes landing in order, one of which (`opacity: 0 → 1`) gates the
   visibility of the pill. The same code painted fine on web and on the release build, so the
   failure was a race, not a logic error — and a race that hides the ACTIVE tab is not
   acceptable.

   The fix: the thumb's box is plain React state derived from the measured cells with the
   functions below. Visibility no longer depends on any cross-thread write — if a cell has been
   measured the pill exists, at the right place, on the first committed frame. Only the SLIDE
   between cells is animated (a Reanimated layout transition), and an animation failing can
   never hide the pill.
   ========================================================= */

export interface CellBox { x: number; width: number }
export type CellMap<K extends string> = Partial<Record<K, CellBox>>

/** The box the thumb should occupy for `value`, or null until that cell has been measured. */
export function thumbBoxFor<K extends string>(cells: CellMap<K>, value: K): CellBox | null {
  const c = cells[value]
  if (!c) return null
  if (!Number.isFinite(c.x) || !Number.isFinite(c.width) || c.width <= 0) return null
  return { x: c.x, width: c.width }
}

export function sameBox(a: CellBox | null, b: CellBox | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  // sub-pixel jitter from onLayout must not re-render (or restart a slide)
  return Math.abs(a.x - b.x) < 0.25 && Math.abs(a.width - b.width) < 0.25
}

/** Slide only when there WAS a previous box (first placement snaps) and motion is allowed. */
export function slideDuration(prev: CellBox | null, next: CellBox | null, motionMs: number): number {
  if (!prev || !next || sameBox(prev, next)) return 0
  return motionMs > 0 ? motionMs : 0
}
