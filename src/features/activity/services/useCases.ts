/* =========================================================
   Activity use cases — the history rules that used to live in
   ActivityScreen / SearchHistoryScreen, as React-free functions.
   The FIRST parameter is the gateway contract.

     loadActivityPage   cursor paging via the inclusive `to` bound
     classifyLiveRow    prepend / refetch / ignore for a stream row
     removeActivity     optimistic delete with 404-is-fine + rollback
     clearActivity      bulk clear with the documented 10 000-row cap
     groupByDay         day buckets for a sectioned list

   Server quirk (activity.md §1): `page` is NOT applied. Walk back
   by passing the oldest row's `createdAt` as the INCLUSIVE `to`
   bound — so the anchor row always comes back, and a page with
   nothing new is how the end of history announces itself.
   ========================================================= */
import { isNotFound } from '@/shared/api/errors.js'
import type { ActivityGateway, ActivityItem, ActivityListOptions, ActivityType } from '../types'

/** `DELETE /activity?type=` removes at most this many rows per call. */
export const CLEAR_CAP = 10000

export type ActivityFilters = Pick<ActivityListOptions, 'types' | 'from' | 'to'>

export interface ActivityPage {
  items: ActivityItem[]
  /** `createdAt` of the oldest row, to pass back as the next `to`. null = end. */
  nextCursor: string | null
}

/** One page of history. `cursor` (the previous page's oldest createdAt) wins
 *  over a user-chosen `to`. Rows in `seenIds` (the anchor + anything already
 *  on screen) are dropped; when nothing new arrives the cursor is null. */
export async function loadActivityPage(
  gw: ActivityGateway,
  filters: ActivityFilters = {},
  opts: { cursor?: string | null; size?: number; seenIds?: Iterable<string>; signal?: AbortSignal } = {},
): Promise<ActivityPage> {
  const size = opts.size ?? 30
  const rows = await gw.list({
    types: filters.types,
    from: filters.from,
    to: opts.cursor ?? filters.to,
    size,
    signal: opts.signal,
  })
  const seen = new Set(opts.seenIds ?? [])
  const items = rows.filter(r => !seen.has(r.id))
  const oldest = rows.length ? rows[rows.length - 1].createdAt : null
  /* No progress == exhausted: `to` is inclusive, so a page whose oldest row is
     the bound itself would otherwise loop forever. */
  const done = !rows.length || !oldest || oldest === opts.cursor || (!!opts.cursor && !items.length)
  return { items, nextCursor: done ? null : oldest }
}

export type LiveDecision = 'prepend' | 'refetch' | 'ignore'

/** What to do with a row pushed over the stream. A flat event the server did
 *  not enrich degrades to label 'Activity' with no subtitle — prepending that
 *  would paint a blank row, so it triggers a refetch of the newest window. */
export function classifyLiveRow(row: ActivityItem, filters: ActivityFilters, current: Pick<ActivityItem, 'id'>[]): LiveDecision {
  if (row.label === 'Activity' && !row.subtitle) return 'refetch'
  if (filters.types?.length && row.type && !filters.types.includes(row.type)) return 'ignore'
  // A `to` bound means the user is reading history, not watching the present.
  if (filters.to) return 'ignore'
  if (current.some(r => r.id === row.id)) return 'ignore'
  return 'prepend'
}

/** Delete one entry optimistically. 404 = already gone, so the removal was
 *  right; anything else restores the row at its old index and rethrows. */
export async function removeActivity(
  gw: ActivityGateway,
  rows: ActivityItem[],
  id: string,
  apply: (next: ActivityItem[]) => void,
): Promise<void> {
  const index = rows.findIndex(r => r.id === id)
  const row = rows[index]
  apply(rows.filter(r => r.id !== id))
  try {
    await gw.remove(id)
  } catch (e) {
    if (isNotFound(e)) return
    if (row) {
      const at = index < 0 ? rows.length : Math.min(index, rows.length)
      apply([...rows.slice(0, at), row, ...rows.slice(at)])
    }
    throw e
  }
}

export interface ClearResult { deleted: number; capReached: boolean }

/** Clear one type (or everything). `capReached` means "call me again". */
export async function clearActivity(gw: ActivityGateway, type?: ActivityType | null): Promise<ClearResult> {
  const res = await gw.clear(type ?? undefined)
  const deleted = Number(res?.deleted ?? 0)
  return { deleted, capReached: deleted >= CLEAR_CAP }
}

/** Newest-first rows → ordered day buckets (local time, `YYYY-MM-DD`). */
export function groupByDay(rows: ActivityItem[]): { day: string; items: ActivityItem[] }[] {
  const out: { day: string; items: ActivityItem[] }[] = []
  for (const r of rows) {
    const d = new Date(r.createdAt)
    const day = Number.isNaN(d.getTime())
      ? 'unknown'
      : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const last = out.at(-1)
    if (last && last.day === day) last.items.push(r)
    else out.push({ day, items: [r] })
  }
  return out
}
