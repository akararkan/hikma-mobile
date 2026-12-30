/* =========================================================
   Your activity, manage page: list state, cursor paging, month groups.

   Pure. The server pages by cursor (30 a page) and owns the order;
   the client never re-sorts what it loaded, it only

     - replaces the list with page 1 (first load, refresh, new filter),
     - appends the next page without duplicates,
     - drops rows that left (deleted, unliked, removed this session),
     - puts rows back where they were (Undo, a failed send).

   A row removed this session (a tombstone) never comes back from a
   late page: the same rule as the older Activity lists.
   ========================================================= */
import { localDayKey, safeTimeZone } from './activityDays.ts'
import type { ManageItem, ManagePage } from './manageWire.ts'

export interface ListState {
  items: ManageItem[]
  /** Cursor for the next page, null on the last page (or before the first). */
  cursor: string | null
  done: boolean
}

export const emptyList = (): ListState => ({ items: [], cursor: null, done: false })

const keep = (tombs: ReadonlySet<string> | undefined, i: ManageItem) => !tombs || !tombs.has(i.key)

/** Page 1 replaces everything (first load, pull to refresh, a new sort or filter). */
export function firstPage(page: ManagePage, tombs?: ReadonlySet<string>): ListState {
  const seen = new Set<string>()
  const items: ManageItem[] = []
  for (const i of page.items) {
    if (seen.has(i.key) || !keep(tombs, i)) continue
    seen.add(i.key)
    items.push(i)
  }
  return { items, cursor: page.nextCursor, done: !page.nextCursor }
}

/** The next page goes on the end; a row already on screen keeps its place (no duplicates, no gaps). */
export function appendPage(state: ListState, page: ManagePage, tombs?: ReadonlySet<string>): ListState {
  const seen = new Set(state.items.map(i => i.key))
  const items = [...state.items]
  for (const i of page.items) {
    if (seen.has(i.key) || !keep(tombs, i)) continue
    seen.add(i.key)
    items.push(i)
  }
  return { items, cursor: page.nextCursor, done: !page.nextCursor }
}

export function removeKeys(state: ListState, keys: ReadonlySet<string>): ListState {
  if (!keys.size) return state
  const items = state.items.filter(i => !keys.has(i.key))
  return items.length === state.items.length ? state : { ...state, items }
}

/** Same order the server uses: newest first by time, the id breaking a tie; oldest first mirrors it. */
export function compareRows(sort: 'desc' | 'asc') {
  return (a: ManageItem, b: ManageItem): number => {
    const ta = Number.isFinite(a.at) ? a.at : 0
    const tb = Number.isFinite(b.at) ? b.at : 0
    if (ta !== tb) return sort === 'desc' ? tb - ta : ta - tb
    if (a.key === b.key) return 0
    return (a.key < b.key ? -1 : 1) * (sort === 'desc' ? 1 : -1)
  }
}

/** Undo, or a failed send: the rows go back to where they were in the order (a row already there is not doubled). */
export function restoreRows(state: ListState, rows: readonly ManageItem[], sort: 'desc' | 'asc', tombs?: ReadonlySet<string>): ListState {
  const have = new Set(state.items.map(i => i.key))
  const back = rows.filter(r => !have.has(r.key) && keep(tombs, r))
  if (!back.length) return state
  return { ...state, items: [...state.items, ...back].sort(compareRows(sort)) }
}

export function patchRow(state: ListState, key: string, fn: (i: ManageItem) => ManageItem): ListState {
  let changed = false
  const items = state.items.map(i => { if (i.key !== key) return i; changed = true; return fn(i) })
  return changed ? { ...state, items } : state
}

/* ── groups ────────────────────────────────────────────────────────── */

export interface MonthGroup { key: string; items: ManageItem[] }

/** Contiguous groups by calendar month in the person's zone, in list order. Key = YYYY-MM, or "unknown" without a time. */
export function groupByMonth(items: readonly ManageItem[], timeZone: string): MonthGroup[] {
  const tz = safeTimeZone(timeZone)
  const out: MonthGroup[] = []
  for (const item of items) {
    const key = Number.isFinite(item.at) ? localDayKey(item.at, tz).slice(0, 7) : 'unknown'
    const last = out[out.length - 1]
    if (last && last.key === key) last.items.push(item)
    else out.push({ key, items: [item] })
  }
  return out
}
