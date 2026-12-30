/* =========================================================
   Your activity: dates, times and counts (brief §6.3, §7.3, §17).

   Pure functions, no React. `Intl` is used where the runtime has
   data for the app's locale; English tables are the fallback, so
   a runtime without the data never shows a raw key or a crash.
   Day keys and API values stay in Latin digits (activityDays.ts).
   ========================================================= */
import { at, type ActivityLang } from './strings.ts'
import type { SectionKey } from './activityDays.ts'

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The locale tag Intl should use. Strings are English for now, so dates follow them. */
export function intlLocale(lang: ActivityLang): string {
  return lang === 'ar' ? 'ar' : lang === 'ckb' ? 'ckb' : 'en'
}

const fmtCache = new Map<string, Intl.DateTimeFormat | null>()
function fmt(locale: string, timeZone: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat | null {
  const key = `${locale}|${timeZone}|${JSON.stringify(opts)}`
  if (fmtCache.has(key)) return fmtCache.get(key) ?? null
  let f: Intl.DateTimeFormat | null = null
  try { f = new Intl.DateTimeFormat(locale, { timeZone, ...opts }) } catch { f = null }
  fmtCache.set(key, f)
  return f
}

/** Local wall-clock parts of an instant in a zone, via formatToParts (Latin digits). */
function parts(atMs: number, timeZone: string): { y: number; m: number; d: number; wd: number; hh: number; mm: number } {
  const f = fmt('en-US', timeZone, { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const out = { y: 1970, m: 1, d: 1, wd: 0, hh: 0, mm: 0 }
  if (!f) { const dt = new Date(atMs); return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay(), hh: dt.getUTCHours(), mm: dt.getUTCMinutes() } }
  for (const p of f.formatToParts(atMs)) {
    if (p.type === 'year') out.y = Number(p.value)
    else if (p.type === 'month') out.m = Number(p.value)
    else if (p.type === 'day') out.d = Number(p.value)
    else if (p.type === 'hour') out.hh = Number(p.value) % 24
    else if (p.type === 'minute') out.mm = Number(p.value)
    else if (p.type === 'weekday') out.wd = Math.max(0, DAYS_SHORT_EN.indexOf(p.value))
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The 12- or 24-hour preference of the device, read once from Intl (24 h when unknown). */
let hour12Cache: boolean | null = null
export function prefers12h(): boolean {
  if (hour12Cache != null) return hour12Cache
  try { hour12Cache = Boolean(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12) } catch { hour12Cache = false }
  return hour12Cache
}

export function clockTime(atMs: number, timeZone: string, h12 = prefers12h()): string {
  const p = parts(atMs, timeZone)
  if (!h12) return `${pad(p.hh)}:${pad(p.mm)}`
  const h = p.hh % 12 === 0 ? 12 : p.hh % 12
  return `${h}:${pad(p.mm)} ${p.hh < 12 ? 'AM' : 'PM'}`
}

/** Section header text. `month:YYYY-MM` shows the month name, plus the year when it is not this year. */
export function sectionTitle(key: SectionKey, lang: ActivityLang, nowMs: number, timeZone: string): string {
  switch (key) {
    case 'today': return at(lang, 'activity.section.today')
    case 'yesterday': return at(lang, 'activity.section.yesterday')
    case 'thisWeek': return at(lang, 'activity.section.thisWeek')
    case 'thisMonth': return at(lang, 'activity.section.thisMonth')
    case 'unknown': return at(lang, 'activity.section.unknown')
    default: {
      const [y, m] = key.slice(6).split('-').map(Number)
      const month = MONTHS_EN[(m || 1) - 1] ?? ''
      const thisYear = parts(nowMs, timeZone).y
      return y === thisYear ? month : `${month} ${y}`
    }
  }
}

/** Row time by section (brief §7.3): clock for today/yesterday, weekday + clock this week, day + month after. */
export function rowTime(atMs: number, section: SectionKey, timeZone: string, h12 = prefers12h()): string {
  if (!Number.isFinite(atMs)) return ''
  if (section === 'today' || section === 'yesterday') return clockTime(atMs, timeZone, h12)
  const p = parts(atMs, timeZone)
  if (section === 'thisWeek') return `${DAYS_SHORT_EN[p.wd]} ${clockTime(atMs, timeZone, h12)}`
  return `${p.d} ${MONTHS_SHORT_EN[p.m - 1]}`
}

/** "29 Dec", or "29 Dec 2025" when the year is not the current one (the manage page's row date). */
export function dayMonthLabel(atMs: number, timeZone: string, nowMs: number): string {
  if (!Number.isFinite(atMs)) return ''
  const p = parts(atMs, timeZone)
  const thisYear = parts(nowMs, timeZone).y
  return `${p.d} ${MONTHS_SHORT_EN[p.m - 1]}${p.y === thisYear ? '' : ` ${p.y}`}`
}

/** Month header for a "YYYY-MM" key: "December 2026". */
export function monthYearTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m || m < 1 || m > 12) return ''
  return `${MONTHS_EN[m - 1]} ${y}`
}

/** Full date and time for a long press or a screen reader. */
export function fullDateTime(atMs: number, timeZone: string, h12 = prefers12h()): string {
  const p = parts(atMs, timeZone)
  return `${p.d} ${MONTHS_EN[p.m - 1]} ${p.y}, ${clockTime(atMs, timeZone, h12)}`
}

/** Grouped up to 99,999, then compact (12K, 1.2M); at the server's cap "10K+". */
export function countLabel(n: number | null | undefined, cap?: number): string {
  if (n == null || !Number.isFinite(n)) return ''
  const v = Math.max(0, Math.trunc(n))
  const compact = (x: number) => {
    if (x >= 1_000_000) return `${trim(x / 1_000_000)}M`
    return `${trim(x / 1000)}K`
  }
  if (cap != null && v >= cap) return `${compact(cap)}+`
  if (v <= 99_999) return v.toLocaleString('en-US')
  return compact(v)
}
function trim(x: number): string {
  const r = x >= 100 ? Math.floor(x) : Math.floor(x * 10) / 10
  return String(r).replace(/\.0$/, '')
}

/** The device's IANA zone, UTC when the runtime cannot say. */
export function deviceTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

/** First day of the week for the locale (0 Sunday … 6 Saturday); Saturday when the runtime has no weekInfo. */
export function localeWeekStart(locale: string): number {
  try {
    const L = new Intl.Locale(locale) as unknown as { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    const info = L.getWeekInfo?.() ?? L.weekInfo
    if (info?.firstDay) return info.firstDay % 7
  } catch { /* fall through */ }
  return 6
}
