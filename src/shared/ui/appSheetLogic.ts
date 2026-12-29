/* =========================================================
   appSheetLogic — the pure maths behind AppSheet.

   Create-flow brief §4.2: detents (fit | half | full), snap to the
   nearest detent, a fast flick (~500 px/s) snaps in the flick
   direction, a light rubber-band past the top detent, soft
   resistance below the lowest one before dismiss, nesting depth
   <= 2, and a second sheet waits for the first one's animation.

   Import-free and framework-free so `node --test` can pin every
   rule (src/shared/ui/__tests__/appSheetLogic.test.mjs). Functions
   that run inside gesture worklets carry the 'worklet' directive;
   in plain Node it is just a harmless string statement.

   COORDINATES. A sheet's plate is laid out at the height of its
   TALLEST detent and moved with translateY. `offset` is therefore
   "how far the plate is pushed down from fully expanded": the
   tallest detent has offset 0, a shorter one a positive offset,
   and dismissal is an offset of the whole plate height.
   ========================================================= */

export type Detent = 'fit' | 'half' | 'full'

/** Ascending by height. Used for ordering ties and for cycling. */
export const DETENT_ORDER: readonly Detent[] = ['fit', 'half', 'full']

export const FLICK_VELOCITY = 500        // px/s — starting value, tune on devices (§4.2)
export const DISMISS_FRACTION = 0.3      // drag past 30% of the lowest detent to dismiss
export const MIN_FIT_HEIGHT = 120
export const FULL_RATIO = 0.92           // "about 92% of screen, below the status bar"
export const HALF_RATIO = 0.5
export const TOP_GAP = 8                 // breathing room under the status bar
export const STOP_MERGE_PX = 8           // two detents closer than this are one stop
export const PANEL_MIN_WIDTH = 840       // at/above this the sheet becomes a centred panel
export const PANEL_MAX_WIDTH = 640
export const MAX_DEPTH = 2

export interface StopInputs {
  screenH: number
  topInset?: number
  keyboardH?: number
  /** Natural height of header + body content + footer; null until measured. */
  contentH?: number | null
}

export interface DetentStop { detent: Detent; height: number }

/** The tallest sheet that fits above the keyboard and below the status bar. */
export function fullHeight({ screenH, topInset = 0, keyboardH = 0 }: StopInputs): number {
  const cap = screenH - keyboardH - topInset - TOP_GAP
  return Math.max(MIN_FIT_HEIGHT, Math.min(screenH * FULL_RATIO, cap))
}

/**
 * Resolve the allowed detents to concrete heights: sorted ascending and
 * de-duplicated (a `fit` that is as tall as `half` is the same stop, so a
 * flick never "moves" between two identical heights).
 */
export function resolveStops(detents: readonly Detent[], inputs: StopInputs): DetentStop[] {
  const full = fullHeight(inputs)
  const half = Math.min(inputs.screenH * HALF_RATIO, full)
  const content = inputs.contentH == null ? null : Math.max(MIN_FIT_HEIGHT, Math.min(inputs.contentH, full))
  // Until the content is measured, `fit` is provisionally the half height.
  const fit = content ?? half
  const heightOf: Record<Detent, number> = { fit, half, full }

  const wanted = DETENT_ORDER.filter(d => detents.includes(d))
  const list = (wanted.length ? wanted : (['fit'] as Detent[])).map(d => ({ detent: d, height: heightOf[d] }))
  list.sort((a, b) => a.height - b.height || DETENT_ORDER.indexOf(a.detent) - DETENT_ORDER.indexOf(b.detent))

  const out: DetentStop[] = []
  for (const s of list) {
    const prev = out[out.length - 1]
    if (prev && s.height - prev.height < STOP_MERGE_PX) {
      // Same stop: keep the taller height, and the more specific (taller) name.
      out[out.length - 1] = { detent: s.detent, height: Math.max(prev.height, s.height) }
    } else out.push(s)
  }
  return out
}

/** The plate is as tall as its tallest stop. */
export function plateHeight(stops: readonly DetentStop[]): number {
  return stops.length ? stops[stops.length - 1].height : 0
}

/** Offsets (px pushed down from fully expanded), ascending — index 0 is the tallest stop. */
export function stopOffsets(stops: readonly DetentStop[]): number[] {
  const max = plateHeight(stops)
  return stops.map(s => max - s.height).sort((a, b) => a - b)
}

/** The stop for a detent, or the closest one when the detent was merged away. */
export function stopIndexFor(stops: readonly DetentStop[], detent: Detent): number {
  const exact = stops.findIndex(s => s.detent === detent)
  if (exact >= 0) return exact
  const want = DETENT_ORDER.indexOf(detent)
  let best = 0
  let bestDist = Infinity
  stops.forEach((s, i) => {
    const d = Math.abs(DETENT_ORDER.indexOf(s.detent) - want)
    if (d < bestDist) { best = i; bestDist = d }
  })
  return best
}

/** Stops are ascending by height; offsets ascending means the REVERSE index. */
export function offsetIndexForStopIndex(stops: readonly DetentStop[], stopIndex: number): number {
  return stops.length - 1 - stopIndex
}

export function rubberBand(overshoot: number, limit = 80, c = 0.55): number {
  'worklet'
  if (overshoot <= 0) return 0
  return (1 - 1 / ((overshoot * c) / limit + 1)) * limit
}

export type SnapResult = { kind: 'detent'; index: number } | { kind: 'dismiss' }

export interface SnapInput {
  /** Ascending offsets; offsets[0] is the tallest stop (0). */
  offsets: readonly number[]
  /** Offset that means "gone" — the plate's full height. */
  dismissOffset: number
  /** Where the finger let go. */
  y: number
  /** px/s, positive = moving down. */
  velocityY: number
  dismissible: boolean
  flick?: number
  dismissFraction?: number
}

/**
 * Where a released drag lands (§4.2): a fast flick moves one stop in the
 * flick direction from the stop the sheet is nearest to (dismissing past the
 * lowest stop); a slow release snaps
 * to the nearest stop and dismisses once dragged far enough below the
 * lowest one.
 */
export function resolveSnap(input: SnapInput): SnapResult {
  'worklet'
  const { offsets, dismissOffset, y, velocityY, dismissible } = input
  const flick = input.flick ?? FLICK_VELOCITY
  const fraction = input.dismissFraction ?? DISMISS_FRACTION
  const last = offsets.length - 1
  const lowest = offsets[last]

  let nearest = 0
  let best = Infinity
  for (let i = 0; i <= last; i++) {
    const d = Math.abs(offsets[i] - y)
    if (d < best) { best = d; nearest = i }
  }

  if (velocityY > flick) {
    // Flick down: one stop below the stop the sheet is "at", else dismiss.
    if (nearest < last) return { kind: 'detent', index: nearest + 1 }
    return dismissible ? { kind: 'dismiss' } : { kind: 'detent', index: last }
  }
  if (velocityY < -flick) {
    // Flick up: one stop above, topping out at the tallest.
    return { kind: 'detent', index: Math.max(0, nearest - 1) }
  }

  if (dismissible && y > lowest) {
    const lowestHeight = dismissOffset - lowest
    if (y - lowest > fraction * lowestHeight) return { kind: 'dismiss' }
  }
  return { kind: 'detent', index: nearest }
}

/** Where the plate is allowed to be while the finger is down (rubber bands included). */
export function constrainDrag(
  next: number, topOffset: number, lowestOffset: number, dismissible: boolean,
): number {
  'worklet'
  if (next < topOffset) return topOffset - rubberBand(topOffset - next)
  if (!dismissible && next > lowestOffset) return lowestOffset + rubberBand(next - lowestOffset, 40)
  return next
}

/** Handle button: collapsed -> half -> full -> back to the lowest (§4.3). */
export function cycleDetent(stops: readonly DetentStop[], current: Detent): Detent {
  if (stops.length < 2) return stops[0]?.detent ?? current
  const i = stopIndexFor(stops, current)
  return stops[(i + 1) % stops.length].detent
}

/** Screen-reader increment (+1) / decrement (-1): clamps, never wraps or dismisses. */
export function stepDetent(stops: readonly DetentStop[], current: Detent, dir: 1 | -1): Detent {
  if (!stops.length) return current
  const i = stopIndexFor(stops, current)
  const j = Math.max(0, Math.min(stops.length - 1, i + dir))
  return stops[j].detent
}

/* ---------------------------------------------------------
   Nesting (§4.2): maximum depth 2. A third level is a design
   smell — it still opens (never strand the user) but reports.
   --------------------------------------------------------- */

export interface SheetStack {
  push(id: string): { depth: number; exceeded: boolean }
  remove(id: string): void
  depthOf(id: string): number
  isTop(id: string): boolean
  size(): number
}

export function createSheetStack(maxDepth = MAX_DEPTH): SheetStack {
  const ids: string[] = []
  return {
    push(id) {
      if (!ids.includes(id)) ids.push(id)
      const depth = ids.indexOf(id) + 1
      return { depth, exceeded: depth > maxDepth }
    },
    remove(id) {
      const i = ids.indexOf(id)
      if (i >= 0) ids.splice(i, 1)
    },
    depthOf(id) { return ids.indexOf(id) + 1 },
    isTop(id) { return ids.length > 0 && ids[ids.length - 1] === id },
    size() { return ids.length },
  }
}

/** Extra time for the native window of a closed modal sheet to go away after it unmounts. */
export const NATIVE_DISMISS_MS = 80

/**
 * Two sheets opened in quick succession: the second waits for the first's open animation, AND for any modal sheet
 * that is still closing to be fully gone. On iOS a native Modal presented while another Modal is still dismissing
 * either never appears or is torn down with it, leaving an invisible window over the app: "Delete post" opened the
 * confirm 90 ms after the menu began its 250 ms close, so the confirm never showed and the app looked frozen.
 */
export function openDelay(now: number, previousOpenEndsAt: number, previousCloseEndsAt = 0): number {
  return Math.max(0, Math.round(Math.max(previousOpenEndsAt, previousCloseEndsAt) - now))
}

/** Presentation: a wide window turns the sheet into a centred panel (§4.2 "Large screens"). */
export function presentationFor(windowWidth: number): 'sheet' | 'panel' {
  return windowWidth >= PANEL_MIN_WIDTH ? 'panel' : 'sheet'
}
