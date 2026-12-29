/* =========================================================
   reorderMath — pure maths for a long-press drag reorder of a ROW of tiles
   (the post edit strip and the layout sheet).

   ERASABLE TypeScript (no enums / parameter properties) so `node --test` runs
   it directly. Nothing here touches React Native; the gesture code feeds it
   plain numbers.

   Direction: the row is a flex row inside a root that declares `direction`.
   In RTL, logical index 0 sits at the RIGHT, so a finger moving LEFT moves a
   tile toward a HIGHER index. `shiftForDrag` folds that in, so the caller only
   passes the raw (physical) horizontal translation.
   ========================================================= */

const num = (n: unknown, d = 0): number => (typeof n === 'number' && Number.isFinite(n) ? n : d)
const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(n, lo), hi)

/** A copy of `list` with the element at `from` moved to `to` (indices are clamped; a no-op returns the same array). */
export function moveInList<T>(list: readonly T[], from: number, to: number): T[] {
  const n = list.length
  if (n === 0) return []
  const f = clamp(Math.trunc(num(from)), 0, n - 1)
  const t = clamp(Math.trunc(num(to)), 0, n - 1)
  const out = list.slice()
  if (f === t) return out
  const [item] = out.splice(f, 1)
  out.splice(t, 0, item as T)
  return out
}

/** How many slots a tile has moved for a physical horizontal drag of `dx` px (slot = tile width + gap). */
export function shiftForDrag(dx: number, slot: number, rtl: boolean): number {
  if (!(slot > 0)) return 0
  const logical = rtl ? -num(dx) : num(dx)
  return Math.round(logical / slot)
}

/** The slot a dragged tile would drop into. */
export function dropIndex(from: number, dx: number, slot: number, count: number, rtl: boolean): number {
  if (count <= 0) return 0
  return clamp(Math.trunc(num(from)) + shiftForDrag(dx, slot, rtl), 0, count - 1)
}

/**
 * Where a tile that is NOT being dragged sits while another tile hovers over `hover`: tiles between the
 * dragged tile's home and the hover slot slide one slot toward the vacated place. Returns the tile's slot.
 */
export function slotWhileDragging(index: number, from: number, hover: number): number {
  if (index === from) return hover
  if (from < hover && index > from && index <= hover) return index - 1
  if (from > hover && index < from && index >= hover) return index + 1
  return index
}

/** Physical x translation (px, relative to the tile's home) to draw a tile in `slot` instead of `index`. */
export function offsetForSlot(index: number, slot: number, tileSlot: number, rtl: boolean): number {
  const logical = (slot - index) * tileSlot
  if (logical === 0) return 0                      // never -0
  return rtl ? -logical : logical
}

/** The reading-order announcement for assistive tech after a move (1-based). */
export function moveAnnouncement(from: number, to: number, count: number): { position: number; of: number; moved: boolean } {
  return { position: clamp(Math.trunc(num(to)), 0, Math.max(0, count - 1)) + 1, of: count, moved: from !== to }
}

/* ---------------------------------------------------------
   Grid of tiles (wraps into rows, so a drag never has to scroll).
   Slot order is READING order: slot 0 is the start of the first row — the
   left in LTR, the right in RTL. Positions are PHYSICAL px inside a container
   `width` wide.
   --------------------------------------------------------- */

export function gridColumns(width: number, tile: number, gap: number): number {
  if (!(tile > 0) || !(width > 0)) return 1
  return Math.max(1, Math.floor((width + gap) / (tile + gap)))
}

export function gridHeight(count: number, cols: number, tile: number, gap: number): number {
  if (count <= 0) return 0
  const rows = Math.ceil(count / Math.max(1, cols))
  return rows * tile + (rows - 1) * gap
}

/** Physical top-left of a slot. */
export function slotOrigin(slot: number, cols: number, tile: number, gap: number, width: number, rtl: boolean): { x: number; y: number } {
  const c = Math.max(1, cols)
  const col = slot % c
  const row = Math.floor(slot / c)
  const fromStart = col * (tile + gap)
  return { x: rtl ? width - tile - fromStart : fromStart, y: row * (tile + gap) }
}

/** The slot under a physical point (clamped to the tiles that exist). */
export function slotFromPoint(px: number, py: number, cols: number, tile: number, gap: number, width: number, count: number, rtl: boolean): number {
  if (count <= 0) return 0
  const c = Math.max(1, cols)
  const along = rtl ? width - num(px) : num(px)
  const col = clamp(Math.floor(along / (tile + gap)), 0, c - 1)
  const row = Math.max(0, Math.floor(num(py) / (tile + gap)))
  return clamp(row * c + col, 0, count - 1)
}

/** The thin drop marker, in the gap BEFORE `slot` (or after the last tile when slot === count). Physical top-left + height. */
export function dropMarker(slot: number, cols: number, tile: number, gap: number, width: number, rtl: boolean, count: number): { x: number; y: number; h: number } {
  const at = Math.min(Math.max(0, slot), Math.max(0, count))
  // the marker sits before tile `at`; for the very end it sits after the last tile
  const base = at >= count && count > 0 ? slotOrigin(count - 1, cols, tile, gap, width, rtl) : slotOrigin(at, cols, tile, gap, width, rtl)
  const afterLast = at >= count && count > 0
  const toward = rtl ? (afterLast ? -1 : 1) : (afterLast ? 1 : -1)     // which side of the tile the marker sits on
  const x = base.x + (toward > 0 ? tile + gap / 2 : -gap / 2) - 1
  return { x, y: base.y, h: tile }
}
