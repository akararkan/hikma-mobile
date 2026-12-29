/* =========================================================
   Compact counts for tag pages and trending ("12.4K posts").
   Pure and locale-aware without depending on Intl compact
   formatting (Hermes ships a limited Intl): the suffix, decimal
   separator and digit set follow the UI language.

   Rounds to one decimal and carries up (999 950 → 1M, never
   "1000K"). Counts below 1 000 are shown whole.
   ========================================================= */
export type CountLang = 'en' | 'ar' | 'ckb' | 'kmr'

const SUFFIX: Record<CountLang, [string, string, string]> = {
  en: ['K', 'M', 'B'],
  ar: [' ألف', ' مليون', ' مليار'],
  ckb: [' هەزار', ' ملیۆن', ' ملیار'],
  kmr: [' hezar', ' milyon', ' milyar'],
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩'

export interface CountOptions {
  /** Use Arabic-Indic digits (the user's numeral setting). Default: Latin digits. */
  arabicDigits?: boolean
}

function digits(s: string, arabic: boolean): string {
  return arabic ? s.replace(/\d/g, d => ARABIC_INDIC[Number(d)]!) : s
}

export function compactCount(n: number | null | undefined, lang: CountLang = 'en', opts: CountOptions = {}): string {
  const arabic = !!opts.arabicDigits
  const v = Math.max(0, Math.floor(Number(n) || 0))
  const dec = arabic || lang === 'ar' ? '٫' : '.'
  if (v < 1000) return digits(String(v), arabic)
  const units = SUFFIX[lang] ?? SUFFIX.en
  let idx = 0
  let scaled = v / 1000
  while (idx < 2 && Math.round(scaled * 10) / 10 >= 1000) { scaled /= 1000; idx++ }
  const rounded = Math.round(scaled * 10) / 10
  let text = rounded.toFixed(1)
  if (text.endsWith('.0')) text = text.slice(0, -2)
  return digits(text.replace('.', dec), arabic) + units[idx]
}
