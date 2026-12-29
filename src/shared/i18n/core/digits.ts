/* =========================================================
   Digits. Stored and transmitted numbers are ALWAYS ASCII; only what is drawn changes.
   Pure. Tested: i18n/__tests__/core.test.mjs.
   ========================================================= */
import type { DigitFamily } from './locales.ts'

const ARABIC_INDIC = 0x0660 // ٠١٢٣٤٥٦٧٨٩
const EXTENDED = 0x06f0 // ۰۱۲۳۴۵۶۷۸۹ — Persian and Urdu forms, also what some Kurdish keyboards type

/** Any digit family → ASCII. Use before parsing, comparing, searching or sending to the server. */
export function normalizeDigits(input: string): string {
  let out = ''
  for (const ch of String(input ?? '')) {
    const c = ch.codePointAt(0) as number
    if (c >= ARABIC_INDIC && c <= ARABIC_INDIC + 9) out += String(c - ARABIC_INDIC)
    else if (c >= EXTENDED && c <= EXTENDED + 9) out += String(c - EXTENDED)
    else out += ch
  }
  return out
}

/** ASCII digits → the chosen family. Display only. Separators are left alone: grouping is the formatter's job. */
export function toDigitFamily(input: string | number, family: DigitFamily): string {
  const ascii = normalizeDigits(String(input ?? ''))
  if (family === 'latn') return ascii
  return ascii.replace(/[0-9]/g, (d) => String.fromCodePoint(ARABIC_INDIC + Number(d)))
}

/** A number typed in any digit family ("٢٠٢٦", "۲۰۲۶", "2026") → the integer, or null when it is not one. */
export function parseInteger(input: string): number | null {
  const s = normalizeDigits(String(input ?? '')).replace(/[\s\u066C,]/g, '') // spaces, Arabic and Latin group marks
  return /^[+-]?\d+$/.test(s) ? Number(s) : null
}
