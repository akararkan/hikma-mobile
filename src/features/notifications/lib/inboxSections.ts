/* =========================================================
   Inbox sections (brief §6.1): New (unread) · Today · This week · Earlier.
   Rows sort by `updatedAt` (an aggregated row that gets a new actor moves
   up and becomes unread again, §3.4). Pure: caller injects `now`.
   ========================================================= */
import { daysBetween } from '../../messaging/lib/dayPill.ts'
import { filterOf, type InboxFilter } from './catalogue.ts'

export interface InboxRow {
  id: string
  type: string
  updatedAt: number
  /** Not opened / marked read. */
  unread: boolean
}

export type SectionKey = 'new' | 'today' | 'week' | 'earlier'
export interface Section<T extends InboxRow> { key: SectionKey; rows: T[] }

export function sectionOf(row: InboxRow, now: number): SectionKey {
  if (row.unread) return 'new'
  const d = daysBetween(new Date(row.updatedAt), new Date(now))
  if (d <= 0) return 'today'
  if (d <= 6) return 'week'
  return 'earlier'
}

/** Filter chips: All · Interactions · Followers · Shares · Your uploads. Unknown types only show under All. */
export function matchesFilter(row: InboxRow, filter: InboxFilter): boolean {
  return filter === 'all' || filterOf(row.type) === filter
}

export function buildSections<T extends InboxRow>(rows: readonly T[], now: number, filter: InboxFilter = 'all'): Section<T>[] {
  const buckets: Record<SectionKey, T[]> = { new: [], today: [], week: [], earlier: [] }
  for (const r of rows) if (matchesFilter(r, filter)) buckets[sectionOf(r, now)].push(r)
  const order: SectionKey[] = ['new', 'today', 'week', 'earlier']
  return order
    .map(key => ({ key, rows: buckets[key].sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1)) }))
    .filter(s => s.rows.length > 0)
}
