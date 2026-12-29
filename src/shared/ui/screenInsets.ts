/* Pure inset arithmetic for the screen scaffold (Screen.tsx). No React, no native modules — so it is
   unit-tested with `node --test` (npm run test:insets).

   The contract: a <Screen edges={[...]}> pads those edges ONCE and records them as "consumed". Anything
   below it that would also pad (Header's status-bar padding, a footer's nav-bar padding) reads the
   remaining insets instead, so nothing is padded twice and nothing is missed. */

export type Edge = 'top' | 'bottom' | 'left' | 'right'
export interface Insets { top: number; bottom: number; left: number; right: number }
export interface Consumed { top: boolean; bottom: boolean; left: boolean; right: boolean }

export const NO_INSETS: Insets = { top: 0, bottom: 0, left: 0, right: 0 }
export const NOTHING_CONSUMED: Consumed = { top: false, bottom: false, left: false, right: false }

/** What a Screen with `edges` adds on top of what its parent already consumed. */
export function consumedBy(edges: readonly Edge[] | undefined, parent: Consumed = NOTHING_CONSUMED): Consumed {
  if (!edges || edges.length === 0) return parent
  return {
    top: parent.top || edges.includes('top'),
    bottom: parent.bottom || edges.includes('bottom'),
    left: parent.left || edges.includes('left'),
    right: parent.right || edges.includes('right'),
  }
}

/** The insets a piece of chrome still has to pad for. The bottom inset also drops to 0 while the
 *  keyboard is open: the keyboard sits above the navigation bar, so padding for the bar as well leaves
 *  a dead gap between a composer toolbar and the keyboard. Negative/NaN inputs collapse to 0. */
export function remainingInsets(raw: Insets, consumed: Consumed, keyboardVisible = false): Insets {
  const n = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0)
  return {
    top: consumed.top ? 0 : n(raw.top),
    bottom: consumed.bottom || keyboardVisible ? 0 : n(raw.bottom),
    left: consumed.left ? 0 : n(raw.left),
    right: consumed.right ? 0 : n(raw.right),
  }
}

/** Bottom padding for a fixed footer/toolbar. */
export function footerPadding(raw: Insets, consumed: Consumed, keyboardVisible = false): number {
  return remainingInsets(raw, consumed, keyboardVisible).bottom
}
