/* The date range of Your Activity (docs/fixes/BRIEF.md §5.4): inclusive calendar days in the user's own time zone,
   sent as instants with `from` inclusive and `to` exclusive (the start of the day after the last day). Built from
   local dates, so a day that loses or gains an hour (DST) is still exactly that day (edge case 22). */

/** Start of a local calendar day (YYYY-MM-DD) `plusDays` later, as an ISO instant; null for anything else. */
export function dayStartIso(ymd: string, plusDays = 0): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const check = new Date(y, mo - 1, d)
  if (check.getFullYear() !== y || check.getMonth() !== mo - 1 || check.getDate() !== d) return null   // 2026-02-30
  return new Date(y, mo - 1, d + plusDays).toISOString()
}
