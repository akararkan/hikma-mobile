/* =========================================================
   Reels viewer — the text rules (Nibras_Reels_Viewer_Prompt §3–§5).

   Pure and framework-free so `node --test` covers every row of
   the spec's tables:

     · publishLabel     §4.2  Just now · 12m · 5h · 3d · 2w ·
                              "Dec 12" · "Dec 12, 2025"
     · fullPublishDate  §4.3  the long form for the tap / reader
     · relativeA11y     §3.3  "published 3 days ago" for readers
     · reelCount        §5.2  0 → '' · 999 · 1.2K · 12K · 1.2M
                              (TRUNCATED, never rounded up)
     · sanitizeName     §3.2  bidi / control / zero-width tricks
     · graphemes        §3.2  count what a person sees as one
                              character (Intl.Segmenter, else a
                              small UAX-29-shaped fallback)
     · handleRun / nameRun    one isolated run each, so '@' never
                              jumps sides in a right-to-left line
     · stripFakeBadge   §3.2  a ✔ typed into a name is not a badge
     · followPill       §5.4  which pill (if any) to show

   Time zones and DST are never computed by hand: the viewer's
   calendar fields come from Intl.DateTimeFormat#formatToParts
   (with the device's own getters as the fallback when Intl is
   missing). Month names and unit words come from the tables
   below, not from Intl, because Hermes ships no Sorani /
   Kurmanji date data — and the spec forbids raw keys or a
   silently-English month inside an Arabic-script line.

   EVERY Arabic, Sorani and Kurmanji string here is a DRAFT that
   needs a native proofreader (docs/REELS_VIEWER.md §strings).
   ========================================================= */
/* Import-free (like search/lib, messaging/lib) so `node --test` can load it.
   The CLDR table is the one in shared/lib/plural.ts. */
type PluralForms = Partial<Record<'zero' | 'one' | 'two' | 'few' | 'many' | 'other', string>> & { other: string }
function pluralCategory(lang: string, n: number): keyof PluralForms {
  const abs = Math.abs(n)
  if (!Number.isInteger(abs)) return 'other'
  if (lang === 'ar') {
    if (abs === 0) return 'zero'
    if (abs === 1) return 'one'
    if (abs === 2) return 'two'
    const m = abs % 100
    if (m >= 3 && m <= 10) return 'few'
    if (m >= 11 && m <= 99) return 'many'
    return 'other'
  }
  return abs === 1 ? 'one' : 'other'
}
function pluralize(lang: string, n: number, forms: PluralForms, display: string): string {
  return (forms[pluralCategory(lang, n)] ?? forms.other).replace(/\{count\}/g, display)
}

export type ViewerLang = 'en' | 'ar' | 'ckb' | 'kmr'

/** Theme wire value (EN | AR | KU) or an i18n code → a viewer language. */
export function viewerLang(raw: string | null | undefined): ViewerLang {
  const v = String(raw || '').toLowerCase()
  if (v === 'ar') return 'ar'
  if (v === 'ku' || v === 'ckb') return 'ckb'
  if (v === 'kmr') return 'kmr'
  return 'en'
}

export interface FormatOptions {
  /** IANA zone, e.g. 'Asia/Baghdad'. Default: the device's own zone. */
  timeZone?: string
  /** Arabic-Indic digits (the user's numeral setting). Default: Latin digits. */
  arabicDigits?: boolean
  /** 12-hour clock for the full date. Default: the locale's own preference. */
  hour12?: boolean
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩'
export function localDigits(s: string, arabic?: boolean): string {
  return arabic ? s.replace(/\d/g, d => ARABIC_INDIC[Number(d)]!) : s
}

/* ---------------------------------------------------------------- strings */

interface LangText {
  justNow: string
  /** Short units — `{n}` is the number. */
  m: string; h: string; d: string; w: string
  /** `{mon}` month name, `{d}` day, `{y}` year. */
  monthDay: string
  monthDayYear: string
  months: string[]
  monthsLong: string[]
  weekdays: string[]
  /** "{date} at {time}" for the long form. */
  dateAtTime: string
  am: string; pm: string
  published: string
  /** Mid-sentence form for the combined reader label. */
  publishedInline: string
  ago: Record<'minute' | 'hour' | 'day' | 'week', PluralForms>
  agoJustNow: string
}

export const VIEWER_TEXT: Record<ViewerLang, LangText> = {
  en: {
    justNow: 'Just now',
    m: '{n}m', h: '{n}h', d: '{n}d', w: '{n}w',
    monthDay: '{mon} {d}',
    monthDayYear: '{mon} {d}, {y}',
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    monthsLong: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    dateAtTime: '{date} at {time}',
    am: 'AM', pm: 'PM',
    published: 'Published {when}',
    publishedInline: 'published {when}',
    ago: {
      minute: { one: '{count} minute ago', other: '{count} minutes ago' },
      hour: { one: '{count} hour ago', other: '{count} hours ago' },
      day: { one: '{count} day ago', other: '{count} days ago' },
      week: { one: '{count} week ago', other: '{count} weeks ago' },
    },
    agoJustNow: 'just now',
  },
  ar: {
    justNow: 'الآن',
    m: '{n} د', h: '{n} س', d: '{n} ي', w: '{n} أ',
    monthDay: '{d} {mon}',
    monthDayYear: '{d} {mon} {y}',
    months: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    monthsLong: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    weekdays: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
    dateAtTime: '{date} الساعة {time}',
    am: 'ص', pm: 'م',
    published: 'نُشر {when}',
    publishedInline: 'نُشر {when}',
    ago: {
      minute: { zero: 'الآن', one: 'منذ دقيقة', two: 'منذ دقيقتين', few: 'منذ {count} دقائق', many: 'منذ {count} دقيقة', other: 'منذ {count} دقيقة' },
      hour: { zero: 'الآن', one: 'منذ ساعة', two: 'منذ ساعتين', few: 'منذ {count} ساعات', many: 'منذ {count} ساعة', other: 'منذ {count} ساعة' },
      day: { zero: 'اليوم', one: 'منذ يوم', two: 'منذ يومين', few: 'منذ {count} أيام', many: 'منذ {count} يومًا', other: 'منذ {count} يوم' },
      week: { zero: 'هذا الأسبوع', one: 'منذ أسبوع', two: 'منذ أسبوعين', few: 'منذ {count} أسابيع', many: 'منذ {count} أسبوعًا', other: 'منذ {count} أسبوع' },
    },
    agoJustNow: 'الآن',
  },
  ckb: {
    justNow: 'ئێستا',
    m: '{n} خ', h: '{n} ک', d: '{n} ڕ', w: '{n} ھ',
    monthDay: '{d}ی {mon}',
    monthDayYear: '{d}ی {mon} {y}',
    months: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
    monthsLong: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
    weekdays: ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'],
    dateAtTime: '{date} کاتژمێر {time}',
    am: 'پ.ن', pm: 'د.ن',
    published: 'بڵاوکرایەوە {when}',
    publishedInline: 'بڵاوکرایەوە {when}',
    ago: {
      minute: { one: '{count} خولەک لەمەوبەر', other: '{count} خولەک لەمەوبەر' },
      hour: { one: '{count} کاتژمێر لەمەوبەر', other: '{count} کاتژمێر لەمەوبەر' },
      day: { one: '{count} ڕۆژ لەمەوبەر', other: '{count} ڕۆژ لەمەوبەر' },
      week: { one: '{count} هەفتە لەمەوبەر', other: '{count} هەفتە لەمەوبەر' },
    },
    agoJustNow: 'ئێستا',
  },
  kmr: {
    justNow: 'Niha',
    m: '{n}deq', h: '{n}s', d: '{n}r', w: '{n}h',
    monthDay: '{d} {mon}',
    monthDayYear: '{d} {mon} {y}',
    months: ['Çil', 'Sib', 'Ada', 'Nîs', 'Gul', 'Hez', 'Tîr', 'Teb', 'Îlo', 'Cot', 'Mij', 'Ber'],
    monthsLong: ['Çile', 'Sibat', 'Adar', 'Nîsan', 'Gulan', 'Hezîran', 'Tîrmeh', 'Tebax', 'Îlon', 'Cotmeh', 'Mijdar', 'Berfanbar'],
    weekdays: ['Yekşem', 'Duşem', 'Sêşem', 'Çarşem', 'Pêncşem', 'În', 'Şemî'],
    dateAtTime: '{date} saet {time}',
    am: 'BN', pm: 'PN',
    published: 'Hate weşandin {when}',
    publishedInline: 'hate weşandin {when}',
    ago: {
      minute: { one: '{count} deqîqe berê', other: '{count} deqîqe berê' },
      hour: { one: '{count} saet berê', other: '{count} saet berê' },
      day: { one: '{count} roj berê', other: '{count} roj berê' },
      week: { one: '{count} hefte berê', other: '{count} hefte berê' },
    },
    agoJustNow: 'niha',
  },
}

const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

/* ---------------------------------------------------------------- calendar */

export interface CalendarFields {
  year: number; month: number; day: number; weekday: number; hour: number; minute: number
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

/** The instant's calendar fields IN THE VIEWER'S ZONE, via Intl when present (DST-correct). */
export function calendarFields(ms: number, timeZone?: string): CalendarFields {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
        weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
      })
      const parts = fmt.formatToParts(new Date(ms))
      const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
      const year = Number(get('year')); const month = Number(get('month')); const day = Number(get('day'))
      const hour = Number(get('hour')) % 24; const minute = Number(get('minute'))
      const weekday = WEEKDAY_INDEX[get('weekday')] ?? new Date(ms).getDay()
      if ([year, month, day, hour, minute].every(Number.isFinite)) return { year, month, day, weekday, hour, minute }
    }
  } catch { /* an unknown zone or a partial Intl — fall back to the device clock fields */ }
  const d = new Date(ms)
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay(), hour: d.getHours(), minute: d.getMinutes() }
}

export function toMs(at: string | number | Date | null | undefined): number | null {
  if (at == null || at === '') return null
  const v = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(String(at))
  return Number.isFinite(v) ? v : null
}

/* ---------------------------------------------------------------- §4.2 */

const MIN = 60_000

/** The server's reel-comment edit window (ReelViewerProperties.comments.editWindowMinutes). */
export const REEL_COMMENT_EDIT_MINUTES = 15

/**
 * Whether a comment written at `createdAt` can still be edited at `now` (server-adjusted). A comment past the window
 * gets no Edit entry: offering it only lets the user type a change the server then refuses (EDIT_WINDOW_CLOSED).
 * An unknown time keeps the entry — the server is the judge then.
 */
export function canEditComment(createdAt: string | number | Date | null | undefined, now: number, minutes = REEL_COMMENT_EDIT_MINUTES): boolean {
  const at = toMs(createdAt)
  return at == null || now - at < minutes * 60_000
}
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/**
 * The short label beside the username. `now` must already be server-adjusted
 * (serverClock.serverNow()) — a future instant (wrong phone clock) reads "Just now".
 * Returns '' for an unparseable timestamp (never a raw key, never "NaN").
 */
export function publishLabel(
  at: string | number | Date | null | undefined,
  now: number,
  lang: ViewerLang = 'en',
  opts: FormatOptions = {},
): string {
  const ms = toMs(at)
  if (ms == null) return ''
  const L = VIEWER_TEXT[lang] ?? VIEWER_TEXT.en
  const n = (v: number) => localDigits(String(v), opts.arabicDigits)
  const age = now - ms
  if (age < MIN) return L.justNow
  if (age < HOUR) return fill(L.m, { n: n(Math.floor(age / MIN)) })
  if (age < DAY) return fill(L.h, { n: n(Math.floor(age / HOUR)) })
  if (age < 7 * DAY) return fill(L.d, { n: n(Math.floor(age / DAY)) })
  if (age < 28 * DAY) return fill(L.w, { n: n(Math.floor(age / (7 * DAY))) })
  const then = calendarFields(ms, opts.timeZone)
  const cur = calendarFields(now, opts.timeZone)
  const mon = L.months[then.month - 1] ?? ''
  const tpl = then.year === cur.year ? L.monthDay : L.monthDayYear
  return fill(tpl, { mon, d: n(then.day), y: n(then.year) })
}

/** "3 days ago" for a screen reader (plural-correct; never the abbreviated label). */
export function relativeA11y(
  at: string | number | Date | null | undefined,
  now: number,
  lang: ViewerLang = 'en',
  opts: FormatOptions = {},
): string {
  const ms = toMs(at)
  if (ms == null) return ''
  const L = VIEWER_TEXT[lang] ?? VIEWER_TEXT.en
  const age = now - ms
  const say = (unit: 'minute' | 'hour' | 'day' | 'week', v: number) =>
    pluralize(lang, v, L.ago[unit], localDigits(String(v), opts.arabicDigits))
  if (age < MIN) return L.agoJustNow
  if (age < HOUR) return say('minute', Math.floor(age / MIN))
  if (age < DAY) return say('hour', Math.floor(age / HOUR))
  if (age < 7 * DAY) return say('day', Math.floor(age / DAY))
  if (age < 28 * DAY) return say('week', Math.floor(age / (7 * DAY)))
  return fullPublishDate(ms, lang, opts)
}

/* ---------------------------------------------------------------- §4.3 */

const INTL_LOCALE: Partial<Record<ViewerLang, string>> = { en: 'en-US', ar: 'ar' }

function clockText(f: CalendarFields, L: LangText, opts: FormatOptions, lang: ViewerLang): string {
  /* 12-hour by default for English (the US/UK long form the spec shows); the
     24-hour clock is the convention for the other three. The caller passes the
     device's own preference when it knows it. */
  const twelve = opts.hour12 ?? (lang === 'en')
  const mm = String(f.minute).padStart(2, '0')
  if (!twelve) return localDigits(`${String(f.hour).padStart(2, '0')}:${mm}`, opts.arabicDigits)
  const h = f.hour % 12 === 0 ? 12 : f.hour % 12
  return localDigits(`${h}:${mm}`, opts.arabicDigits) + ' ' + (f.hour < 12 ? L.am : L.pm)
}

/**
 * The complete date and time in the viewer's zone: "Saturday, December 12, 2026 at 9:41 PM".
 * Intl's own long format for English and Arabic when the engine has it; a verified
 * table-driven form otherwise (Sorani / Kurmanji, or an engine without date data).
 */
export function fullPublishDate(
  at: string | number | Date | null | undefined,
  lang: ViewerLang = 'en',
  opts: FormatOptions = {},
): string {
  const ms = toMs(at)
  if (ms == null) return ''
  const L = VIEWER_TEXT[lang] ?? VIEWER_TEXT.en
  const tag = INTL_LOCALE[lang]
  if (tag) {
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
        const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : tag, {
          timeZone: opts.timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
        }).format(new Date(ms))
        const time = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : tag, {
          timeZone: opts.timeZone, hour: 'numeric', minute: '2-digit', hour12: opts.hour12 ?? (lang === 'en'),
        }).format(new Date(ms))
        /* Only trust it when the engine really localised (a data-less engine
           answers in English for 'ar' — fall through to the table then). */
        const localised = lang === 'en' ? /[A-Za-z]/.test(date) : /[؀-ۿ]/.test(date)
        if (date && time && localised) return localDigits(fill(L.dateAtTime, { date, time }), opts.arabicDigits)
      }
    } catch { /* fall through to the table form */ }
  }
  const f = calendarFields(ms, opts.timeZone)
  const day = localDigits(String(f.day), opts.arabicDigits)
  const year = localDigits(String(f.year), opts.arabicDigits)
  const mon = L.monthsLong[f.month - 1] ?? ''
  const wd = L.weekdays[f.weekday] ?? ''
  const date = lang === 'en' ? `${wd}, ${mon} ${day}, ${year}` : `${wd}، ${day} ${mon} ${year}`.replace('،', lang === 'kmr' ? ',' : '،')
  return fill(L.dateAtTime, { date, time: clockText(f, L, opts, lang) })
}

/**
 * The date under the open caption (2026-12-25): "December 17, 2026 · 6:19 PM" — the full date without the weekday,
 * then the time. Intl for English and Arabic when the engine has the data; the same tables as fullPublishDate otherwise.
 */
export function captionDateTime(
  at: string | number | Date | null | undefined,
  lang: ViewerLang = 'en',
  opts: FormatOptions = {},
): string {
  const ms = toMs(at)
  if (ms == null) return ''
  const L = VIEWER_TEXT[lang] ?? VIEWER_TEXT.en
  const tag = INTL_LOCALE[lang]
  if (tag) {
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
        const loc = lang === 'ar' ? 'ar-u-nu-latn' : tag
        const date = new Intl.DateTimeFormat(loc, { timeZone: opts.timeZone, year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(ms))
        const time = new Intl.DateTimeFormat(loc, {
          timeZone: opts.timeZone, hour: 'numeric', minute: '2-digit', hour12: opts.hour12 ?? (lang === 'en'),
        }).format(new Date(ms))
        const localised = lang === 'en' ? /[A-Za-z]/.test(date) : /[؀-ۿ]/.test(date)
        if (date && time && localised) return localDigits(`${date} · ${time}`, opts.arabicDigits)
      }
    } catch { /* fall through to the table form */ }
  }
  const f = calendarFields(ms, opts.timeZone)
  const day = localDigits(String(f.day), opts.arabicDigits)
  const year = localDigits(String(f.year), opts.arabicDigits)
  const mon = L.monthsLong[f.month - 1] ?? ''
  const date = lang === 'en' ? `${mon} ${day}, ${year}` : `${day} ${mon} ${year}`
  return `${date} · ${clockText(f, L, opts, lang)}`
}

/* ---------------------------------------------------------------- §5.2 */

const COUNT_SUFFIX: Record<ViewerLang, [string, string, string]> = {
  en: ['K', 'M', 'B'],
  ar: [' ألف', ' مليون', ' مليار'],
  ckb: [' هەزار', ' ملیۆن', ' ملیار'],
  kmr: [' hezar', ' milyon', ' milyar'],
}

/**
 * The rail's counter. TRUNCATES — 1,999 is "1.9K", never "2K"; 999,999 is "999K".
 * 0 (and anything not a positive number) is '' — the icon shows with no number.
 */
export function reelCount(n: number | null | undefined, lang: ViewerLang = 'en', opts: { arabicDigits?: boolean } = {}): string {
  const v = Math.floor(Number(n) || 0)
  if (v <= 0) return ''
  const arabic = !!opts.arabicDigits
  const dec = arabic || lang === 'ar' ? '٫' : '.'
  const [K, M, B] = COUNT_SUFFIX[lang] ?? COUNT_SUFFIX.en
  const oneDecimal = (x: number) => {
    const t = Math.floor(x * 10) / 10
    const s = Number.isInteger(t) ? String(t) : t.toFixed(1)
    return localDigits(s.replace('.', dec), arabic)
  }
  if (v < 1_000) return localDigits(String(v), arabic)
  if (v < 10_000) return oneDecimal(v / 1_000) + K
  if (v < 1_000_000) return localDigits(String(Math.floor(v / 1_000)), arabic) + K
  if (v < 1_000_000_000) return oneDecimal(v / 1_000_000) + M
  return oneDecimal(v / 1_000_000_000) + B
}

/** A grouped exact number for a screen reader ("12,400"). */
export function exactCount(n: number | null | undefined, lang: ViewerLang = 'en', opts: { arabicDigits?: boolean } = {}): string {
  const v = Math.max(0, Math.floor(Number(n) || 0))
  const grouped = String(v).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'ar' ? '٬' : ',')
  return localDigits(grouped, opts.arabicDigits)
}

/* ---------------------------------------------------------------- §3.2 names */

const LRI = '⁦'
const FSI = '⁨'
const PDI = '⁩'

const isPictographic = (cp: number) =>
  (cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2600 && cp <= 0x27BF) || (cp >= 0x2300 && cp <= 0x23FF)
  || cp === 0x2B50 || cp === 0x2B55 || (cp >= 0x1F3FB && cp <= 0x1F3FF) || cp === 0xFE0F || cp === 0x20E3

/**
 * The render-side (and save-side) cleaner: control characters, every hidden
 * direction mark/override/isolate, and the zero-width tricks are removed. Two
 * joiners survive: ZWNJ (U+200C — Persian and Kurdish spelling needs it) and
 * ZWJ (U+200D) only INSIDE an emoji sequence (a family / profession emoji is
 * one picture, not two). Whitespace collapses. A name that is nothing but
 * invisible characters comes back ''.
 */
export function sanitizeName(raw: string | null | undefined): string {
  if (!raw) return ''
  const cps = Array.from(String(raw).normalize('NFC'))
  const out: string[] = []
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i]!
    const cp = ch.codePointAt(0)!
    if (cp <= 0x1F || (cp >= 0x7F && cp <= 0x9F)) { out.push(' '); continue }    // controls → space (a tab is a gap)
    if ((cp >= 0x202A && cp <= 0x202E) || (cp >= 0x2066 && cp <= 0x2069)) continue // overrides + isolates
    if (cp === 0x200E || cp === 0x200F || cp === 0x061C) continue                   // LRM / RLM / ALM
    if (cp === 0x200B || cp === 0x2060 || cp === 0xFEFF || cp === 0x180E || cp === 0x2061 || cp === 0x2062 || cp === 0x2063 || cp === 0x2064) continue
    if (cp === 0x200D) {
      const prev = out.length ? out[out.length - 1]!.codePointAt(0)! : 0
      const next = cps[i + 1]?.codePointAt(0) ?? 0
      if (isPictographic(prev) && isPictographic(next)) out.push(ch)
      continue
    }
    out.push(ch)
  }
  const joined = out.join('').replace(/\s+/g, ' ').trim()
  const visible = joined.replace(/[‌‍︎️\s]/g, '')
  return visible ? joined : ''
}

/* A check-mark-looking emoji right after a name must never read as the
   verified badge — only the server flag draws that. */
const FAKE_BADGE_TAIL = /(?:[\s‌‍️]*(?:[✓✔☑✅\u{1F5F8}\u{1F5F9}\u{1F535}\u{1F7E6}\u{1F499}\u{1F4A0}☑]️?))+\s*$/u

export function stripFakeBadge(name: string): string {
  return name.replace(FAKE_BADGE_TAIL, '').trim()
}

/** The display-name pipeline the overlay uses: clean → no fake badge. */
export function displayNameOf(raw: string | null | undefined): string {
  return stripFakeBadge(sanitizeName(raw))
}

/** Handles are Latin letters, digits, dot and underscore (the server's rule). */
export function cleanHandle(raw: string | null | undefined): string {
  return String(raw || '').replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '')
}

/** `@handle` as ONE left-to-right isolated run — the '@' stays attached in RTL. */
export function handleRun(raw: string | null | undefined): string {
  const h = cleanHandle(raw)
  return h ? `${LRI}@${h}${PDI}` : ''
}

/** A display name in its own first-strong isolate (its own first letter picks the direction). */
export function nameRun(raw: string | null | undefined): string {
  const n = displayNameOf(raw)
  return n ? `${FSI}${n}${PDI}` : ''
}

/* ---------------------------------------------------------------- graphemes */

/* The splitter lives in shared/lib/graphemes.ts (chat's Intl.Segmenter shim uses it too); re-exported for callers here. */
import { graphemesFallback } from '../../../shared/lib/graphemes.ts'
export { graphemesFallback }

export function graphemes(s: string | null | undefined): string[] {
  const str = String(s || '')
  if (!str) return []
  try {
    const Seg = (Intl as any)?.Segmenter
    if (typeof Seg === 'function') {
      return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(str), (x: any) => x.segment as string)
    }
  } catch { /* fall through */ }
  return graphemesFallback(str)
}

/** At most `max` visible characters; an ellipsis replaces the last one when cut. Never splits a cluster. */
export function truncateGraphemes(s: string | null | undefined, max: number): string {
  const g = graphemes(s)
  if (g.length <= max) return g.join('')
  return g.slice(0, Math.max(0, max - 1)).join('') + '…'
}

/* ---------------------------------------------------------------- §5.4 */

export type FollowPill = 'none' | 'follow' | 'requested' | 'follow_back'

export interface FollowFacts {
  isMine: boolean
  signedIn: boolean
  /** null = not known yet (status read in flight). */
  following: boolean | null
  /** Server `author.followState`: SELF | MUTUAL | FOLLOWING | FOLLOWS_YOU | NONE (REQUESTED reserved). */
  followState?: string | null
  requested?: boolean
}

export function followPill(f: FollowFacts): FollowPill {
  if (f.isMine) return 'none'
  const state = String(f.followState || '').toUpperCase()
  if (state === 'SELF' || state === 'FOLLOWING' || state === 'MUTUAL' || f.following === true) return 'none'
  if (state === 'REQUESTED' || f.requested) return 'requested'
  if (!f.signedIn) return 'follow'
  if (state === 'FOLLOWS_YOU' || state === 'FOLLOWED_BY') return 'follow_back'
  if (f.following === false || state === 'NONE') return 'follow'
  return 'none'
}

/* ---------------------------------------------------------------- §3 a11y */

const A11Y_TEXT: Record<ViewerLang, { reelBy: string; verified: string }> = {
  en: { reelBy: 'Reel by {handle}', verified: 'verified account' },
  ar: { reelBy: 'مقطع من {handle}', verified: 'حساب موثّق' },
  ckb: { reelBy: 'ڕیلی {handle}', verified: 'هەژماری پشتڕاستکراو' },
  kmr: { reelBy: 'Rîl ji {handle}', verified: 'hesabê piştrastkirî' },
}

/** "Reel by sara.k, verified account, published 3 days ago" — one label for the identity row. */
export function identityA11y(
  handle: string,
  verified: boolean,
  publishedAt: string | number | Date | null | undefined,
  now: number,
  lang: ViewerLang = 'en',
  opts: FormatOptions = {},
): string {
  const A = A11Y_TEXT[lang] ?? A11Y_TEXT.en
  const L = VIEWER_TEXT[lang] ?? VIEWER_TEXT.en
  const parts = [fill(A.reelBy, { handle: cleanHandle(handle) })]
  if (verified) parts.push(A.verified)
  const rel = relativeA11y(publishedAt, now, lang, opts)
  if (rel) parts.push(fill(L.publishedInline, { when: rel }))
  return parts.join(lang === 'ar' || lang === 'ckb' ? '، ' : ', ')
}
