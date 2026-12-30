/* =========================================================
   Your activity, manage page: Select mode rules.

   Pure. A selection is a set of row keys. What is sent is ALWAYS
   built from the selection (BRIEF E5): "Select all", then new rows
   arrive, and only the rows that were selected are acted on. The
   selection is cleared on a tab change (E4), on a filter change,
   and a row that left the list (refresh, another device) falls out
   of it.
   ========================================================= */
import { MANAGE_TABS, type ManageItem, type ManageTab } from './manageWire.ts'

/** BRIEF D3: at most 100 at a time; the 101st shows "You can select up to 100 at a time". */
export const SELECT_CAP = 100

export type Selection = ReadonlySet<string>
export const noSelection: Selection = new Set<string>()

/** Rows a moderator removed cannot be deleted or edited by their owner, so they cannot be picked. */
export const isSelectable = (i: ManageItem): boolean => i.reviewState !== 'removed' && i.canDelete !== false

export interface ToggleResult { next: Selection; /** the 101st was refused */ capped: boolean }

export function toggle(sel: Selection, key: string, cap = SELECT_CAP): ToggleResult {
  if (sel.has(key)) {
    const next = new Set(sel)
    next.delete(key)
    return { next, capped: false }
  }
  if (sel.size >= cap) return { next: sel, capped: true }
  const next = new Set(sel)
  next.add(key)
  return { next, capped: false }
}

export interface SelectAllResult { next: Selection; capped: boolean; allSelected: boolean }

/** Select all on THIS screen (the rows loaded now), up to the cap, in list order. Nothing left to add: all are selected. */
export function selectAll(sel: Selection, items: readonly ManageItem[], cap = SELECT_CAP): SelectAllResult {
  const next = new Set(sel)
  let capped = false
  for (const i of items) {
    if (!isSelectable(i) || next.has(i.key)) continue
    if (next.size >= cap) { capped = true; break }
    next.add(i.key)
  }
  const selectable = items.filter(isSelectable)
  return { next, capped, allSelected: selectable.length > 0 && selectable.every(i => next.has(i.key)) }
}

/** The second tap of "Select all" (everything on screen is already picked): deselect them. */
export function deselectAll(sel: Selection, items: readonly ManageItem[]): Selection {
  const next = new Set(sel)
  for (const i of items) next.delete(i.key)
  return next
}

/** Keys still in the list (a row that left falls out of the selection). */
export function prune(sel: Selection, items: readonly ManageItem[]): Selection {
  if (!sel.size) return sel
  const live = new Set(items.map(i => i.key))
  let drop = false
  for (const k of sel) if (!live.has(k)) { drop = true; break }
  if (!drop) return sel
  const next = new Set<string>()
  for (const k of sel) if (live.has(k)) next.add(k)
  return next
}

/** The rows to act on: exactly the selected ones, in list order, at most the cap. Never "everything loaded". */
export function pick(sel: Selection, items: readonly ManageItem[], cap = SELECT_CAP): ManageItem[] {
  const out: ManageItem[] = []
  for (const i of items) if (sel.has(i.key) && isSelectable(i)) { out.push(i); if (out.length >= cap) break }
  return out
}

/* ── swipe between tabs ────────────────────────────────────────────── */

/** The tab a horizontal swipe leads to, or null (too short, too vertical, or already at the end). Content follows the
 *  finger: swiping toward the start edge reveals the NEXT tab in reading order, which flips in a right-to-left layout. */
export function tabBySwipe(tab: ManageTab, dx: number, dy: number, rtl: boolean, min = 64): ManageTab | null {
  if (Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy) * 1.5) return null
  const towardStart = rtl ? dx > 0 : dx < 0
  const i = MANAGE_TABS.indexOf(tab) + (towardStart ? 1 : -1)
  return MANAGE_TABS[i] ?? null
}
