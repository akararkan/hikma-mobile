/* =========================================================
   Day pill labels (brief §16.2): Today · Yesterday · the weekday name for
   the last 6 days · then a full date. Pure: the caller injects `now` and a
   `names` bag (localised by the screen from the locale files), so the rule
   is testable and the words are never hard-coded here.
   ========================================================= */

export type DayPillNames = {
  today: string
  yesterday: string
  /** Index 0 = Sunday … 6 = Saturday. */
  weekdays: readonly string[]
  /** Full date for older days, e.g. `12 August 2026` (Intl in the screen). */
  fullDate: (d: Date) => string
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Whole local calendar days between `then` and `now` (0 = same day). DST-safe: counts days, not 24 h blocks. */
export function daysBetween(then: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000)
}

export function dayPillLabel(epochMs: number, now: number, names: DayPillNames): string {
  const d = new Date(epochMs)
  const delta = daysBetween(d, new Date(now))
  if (delta <= 0) return names.today          // today (or a slightly-future device clock: never "in 2 days")
  if (delta === 1) return names.yesterday
  if (delta <= 6) return names.weekdays[d.getDay()]
  return names.fullDate(d)
}
