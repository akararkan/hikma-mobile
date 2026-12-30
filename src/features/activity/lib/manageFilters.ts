/* =========================================================
   Your activity, manage page: sort, type and date filters.

   Pure. The date rules are the delicate part (BRIEF E9): "Last 7
   days", "This year" and a custom range are calendar days in the
   PERSON's time zone, sent to the server as UTC instants with
   `from` inclusive and `to` exclusive (the start of the day after
   the last day). So a post made at 00:30 on 1 January local time is
   "this year" even where UTC still says 31 December.

   The range is worked out when the person picks it and kept as two
   day strings, so a cursor made for it stays valid while the page
   is open (a "Last 7 days" chosen yesterday keeps meaning the same
   days until the person picks it again).
   ========================================================= */
import { localDayKey, safeTimeZone } from './activityDays.ts'
import type { ManageTab } from './manageWire.ts'

export type ManageSort = 'desc' | 'asc'
export type DatePreset = 'last7' | 'last30' | 'thisYear' | 'custom'

/** Inclusive local calendar days, YYYY-MM-DD. */
export interface DateRange { preset: DatePreset; fromDay: string; toDay: string }

export interface ManageFilters {
  sort: ManageSort
  /** One of TYPE_VALUES[tab], or null for "All". */
  type: string | null
  range: DateRange | null
}

export const DEFAULT_FILTERS: ManageFilters = { sort: 'desc', type: null, range: null }

/** The Type filter values per tab (BRIEF 4.2). "All" is `null`. */
export const TYPE_VALUES: Record<ManageTab, readonly string[]> = {
  posts: ['post', 'reel', 'story'],
  comments: ['comment', 'reply'],
  likes: ['post', 'reel', 'comment'],
}

export const defaultFilters = (): ManageFilters => ({ ...DEFAULT_FILTERS })

/** Anything off its default (the sort is a choice, not a filter: it never counts as one). */
export const hasActiveFilters = (f: ManageFilters) => f.type != null || f.range != null
export const isDefaultFilters = (f: ManageFilters) => f.sort === 'desc' && !hasActiveFilters(f)

/** A type that does not belong to this tab is dropped (it can only come from a stale state). */
export function normalizeFilters(tab: ManageTab, f: ManageFilters): ManageFilters {
  return {
    sort: f.sort === 'asc' ? 'asc' : 'desc',
    type: f.type && TYPE_VALUES[tab].includes(f.type) ? f.type : null,
    range: f.range && validDay(f.range.fromDay) && validDay(f.range.toDay) && f.range.fromDay <= f.range.toDay ? f.range : null,
  }
}

/* ── calendar days ─────────────────────────────────────────────────── */

export function validDay(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** `ymd` plus `n` calendar days (UTC arithmetic: no daylight-saving gaps). */
export function addDays(ymd: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** The wall clock of `tz` at the instant `atMs`, read back as if it were UTC, minus the instant: the zone's offset. */
function offsetMs(atMs: number, timeZone: string): number {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  const p: Record<string, number> = {}
  for (const part of f.formatToParts(atMs)) if (part.type !== 'literal') p[part.type] = Number(part.value)
  const wall = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!, p.second!)
  return wall - Math.floor(atMs / 1000) * 1000
}

/** The instant (epoch ms) of 00:00 on local day `ymd` in `timeZone`. A day with a midnight gap starts at its first instant. */
export function zonedDayStart(ymd: string, timeZone: string): number {
  const tz = safeTimeZone(timeZone)
  const [y = 1970, m = 1, d = 1] = ymd.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d)
  const first = guess - offsetMs(guess, tz)
  const second = guess - offsetMs(first, tz)       // the offset can differ on the far side of a daylight-saving change
  return second
}

/** The local calendar day of an instant in `timeZone`, YYYY-MM-DD. */
export const dayOf = (atMs: number, timeZone: string) => localDayKey(atMs, safeTimeZone(timeZone))

/* ── ranges ────────────────────────────────────────────────────────── */

/** Last 7 days / Last 30 days (today included) / This year (1 January to today), in the person's zone. */
export function presetRange(preset: Exclude<DatePreset, 'custom'>, nowMs: number, timeZone: string): DateRange {
  const today = dayOf(nowMs, timeZone)
  if (preset === 'last7') return { preset, fromDay: addDays(today, -6), toDay: today }
  if (preset === 'last30') return { preset, fromDay: addDays(today, -29), toDay: today }
  return { preset, fromDay: `${today.slice(0, 4)}-01-01`, toDay: today }
}

/** A custom range from two typed days; null when either is not a real date or the end is before the start. */
export function customRange(fromDay: string, toDay: string): DateRange | null {
  const from = fromDay.trim(), to = toDay.trim()
  if (!validDay(from) || !validDay(to) || from > to) return null
  return { preset: 'custom', fromDay: from, toDay: to }
}

/** `from` (inclusive) and `to` (exclusive) as ISO instants for the server. */
export function rangeToInstants(range: DateRange, timeZone: string): { from: string; to: string } {
  return {
    from: new Date(zonedDayStart(range.fromDay, timeZone)).toISOString(),
    to: new Date(zonedDayStart(addDays(range.toDay, 1), timeZone)).toISOString(),
  }
}

/** What goes into the query string of a list request. */
export interface ManageQuery { type: string | null; sort: ManageSort; from: string | null; to: string | null }
export function toQuery(tab: ManageTab, f: ManageFilters, timeZone: string): ManageQuery {
  const n = normalizeFilters(tab, f)
  const r = n.range ? rangeToInstants(n.range, timeZone) : null
  return { type: n.type, sort: n.sort, from: r?.from ?? null, to: r?.to ?? null }
}

/** A stable text for "did the filters change?" (state reset, cursor binding). */
export function filtersKey(tab: ManageTab, f: ManageFilters): string {
  const n = normalizeFilters(tab, f)
  return `${tab}|${n.sort}|${n.type ?? ''}|${n.range ? `${n.range.fromDay}..${n.range.toDay}` : ''}`
}

/** Does this instant fall inside the range, in the person's zone? (Used by tests and by local checks.) */
export function inRange(atMs: number, range: DateRange, timeZone: string): boolean {
  const { from, to } = rangeToInstants(range, timeZone)
  return atMs >= Date.parse(from) && atMs < Date.parse(to)
}

/* ── removable chips ───────────────────────────────────────────────── */

export type ChipId = 'type' | 'dates'
export function activeChips(tab: ManageTab, f: ManageFilters): ChipId[] {
  const n = normalizeFilters(tab, f)
  return [...(n.type ? ['type' as const] : []), ...(n.range ? ['dates' as const] : [])]
}

/** Remove one chip: only that filter changes, the sort and the other chip stay. */
export function removeChip(f: ManageFilters, chip: ChipId): ManageFilters {
  return chip === 'type' ? { ...f, type: null } : { ...f, range: null }
}

/** "Clear filters": the chips go, the sort stays (it is a choice, not a filter). */
export const clearChips = (f: ManageFilters): ManageFilters => ({ ...f, type: null, range: null })
