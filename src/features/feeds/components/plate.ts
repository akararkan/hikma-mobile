/* =========================================================
   The FEED PLATE — the one geometry every timeline row wears.

   The stele (an inset white card with setback corners and a
   1px course border, floating on the clay ground) is retired
   FOR THE TIMELINE ONLY. A phone feed reads best when the
   content owns the full width and the ground is reduced to
   the seam between two rows: nothing is spent on side margins,
   photographs run edge to edge at their true width, and the
   eye tracks one column instead of a stack of framed objects.

   So a feed row is a FULL-BLEED PLATE: white, no radius, no
   side border, no lines, and one solid grey bar under it.

   2026-12-25 (owner): no rounded cards on Home. 2026-12-26 (owner):
   a thin line "mixed the post types", then a soft 10pt band with
   fine edges was "bad" — "make it as the same style of facebook".
   So the seam is the Facebook one: a slim SOLID grey bar (6pt,
   `feedSeam`), no hairline on either side, rows square and white.

   Everywhere ELSE the stele stands — settings groups, the
   research shelves, sheets, the profile cards. This is the
   timeline's dress, not a new law for the whole app.
   ========================================================= */
import { PixelRatio, StyleSheet } from 'react-native'

/** The gutter a plate keeps around its text. Media ignores it and bleeds. */
export const FEED_GUTTER = 14

/** The SEAM between two rows: a 6 pt solid bar of `feedSeam` (cool grey on white, near-black at night), the
 *  Facebook way (owner, 2026-12-26). No hairlines around it — the bar alone tells one post from the next. */
export const FEED_GAP = 6

/** The dividers INSIDE a row (above a post's actions, above a paper's or question's footer): 1 pt — thicker than a
 *  hairline as the owner asked, still lighter than the seam between rows so a card reads as one piece. */
export const FEED_RULE = PixelRatio.roundToNearestPixel(1)

const sheet = StyleSheet.create({
  /* The caller supplies the colours with `plateColors(c)` — a plate never carries its own. The seam is PAINTED
     as the plate's own bottom border, never left as an empty margin: the list keeps recycled rows parked behind
     the visible ones (web), and a transparent gap would show them through. */
  plate: {
    borderBottomWidth: FEED_GAP,
    overflow: 'hidden',
  },
  /* The in-plate divider: the hairline over the action bar, inset from both
     edges so it reads as a rule rather than a second plate edge. */
  rule: {
    height: FEED_RULE,
    marginHorizontal: FEED_GUTTER,
  },
})

export const feedPlate = sheet.plate

/** The plate's colours: the white row and the grey bar under it. Pass with `feedPlate` (or any style carrying
 *  `borderBottomWidth: FEED_GAP`); set no `borderColor` after it. */
export function plateColors(c: { surface: string; feedSeam: string }) {
  return { backgroundColor: c.surface, borderBottomColor: c.feedSeam }
}
export const feedRule = sheet.rule
