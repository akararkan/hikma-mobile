/* =========================================================
   Reel chrome geometry — the numbers the action rail, the clock
   chip and the progress bar must agree on.

   THE BUG THIS EXISTS FOR: the standing clock ("0:11 / 0:40") sits at the
   bottom END of the card, and so does the last rail button (More). They
   were placed independently, so the clock was drawn over the ••• button and
   the three dots were unreadable. Both now derive from here, and the unit
   test asserts they can never overlap again.

   Pure (no '@/' imports) so node --test can import it.
   ========================================================= */

/** Every rail button's plate: a translucent dark disc behind the glyph.
 *  44pt is also the minimum touch target (§10). */
export const RAIL_PLATE = 44
/** The plate's fill — black at 50%. Over a PURE WHITE frame the plate composites to #808080,
 *  which gives a white glyph 3.95:1 (WCAG non-text contrast needs 3:1). */
export const RAIL_PLATE_ALPHA = 0.5
/** The count under a plate (11.5pt caption, 15pt line) plus its 4pt gap. */
export const RAIL_COUNT_H = 19
/** Vertical gap between two rail items. */
export const RAIL_GAP = 12

/** Progress bar: the scrub hit area (2pt line + 10pt padding either side). */
export const PROGRESS_HIT_H = 22
/** The standing clock row above it: 19pt chip + 6pt breathing room. */
export const CLOCK_ROW_H = 25
/** The empty strip kept between the clock chip and the rail. */
export const CLOCK_RAIL_GAP = 8

/** Distance of the clock chip's TOP edge above the card's `bottomInset`. */
export const CLOCK_TOP = PROGRESS_HIT_H + CLOCK_ROW_H

/** Where the rail's bottom edge sits above `bottomInset`: clear of the clock chip. */
export const RAIL_BOTTOM_OFFSET = CLOCK_TOP + CLOCK_RAIL_GAP

/** Height of the rail: `counted` buttons that carry a count + `plain` that do not. */
export function railExtent(counted: number, plain: number): number {
  const n = counted + plain
  if (n <= 0) return 0
  return counted * (RAIL_PLATE + RAIL_COUNT_H) + plain * RAIL_PLATE + (n - 1) * RAIL_GAP
}

/** Like · Comment · Save · Share (counted) + More (plain). */
export const RAIL_EXTENT = railExtent(4, 1)

export function railBottomFor(bottomInset: number): number {
  return bottomInset + RAIL_BOTTOM_OFFSET
}

/** Does the rail clear the top chrome (tabs + camera) on a screen this tall? */
export function railFits(screenHeight: number, bottomInset: number, chromeBottom: number): boolean {
  const top = screenHeight - (railBottomFor(bottomInset) + RAIL_EXTENT)
  return top >= chromeBottom
}
