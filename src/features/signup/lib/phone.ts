/* =========================================================
   Step 1 helpers: the country list, the default country, and
   turning what was typed into the number we show and send.

   Pure. Uses libphonenumber-js through lib/numberParser.ts (the
   built-in parser is its fallback). The server is the authority; this
   only lets the person fix a typo before a code is spent.
   ========================================================= */
import { callingCodeOf, splitCountry } from '@nibras/signup-core'
import { appNumberParser } from './numberParser.ts'
import type { Msg } from './errors.ts'

export interface Country { readonly iso2: string; readonly name: string; readonly dial: string }

/** Iraq first (the app's home market), then everyone else in the order given (A to Z). Countries the parser does not know are dropped. */
export function orderCountries(all: readonly Country[], first = 'IQ'): Country[] {
  const known = all.filter(c => callingCodeOf(c.iso2) !== null)
  return [...known.filter(c => c.iso2 === first), ...known.filter(c => c.iso2 !== first)]
}

/** Search by name, by dial code ("+964" or "964") or by the two-letter code. */
export function filterCountries(rows: readonly Country[], query: string): Country[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...rows]
  const digits = q.replace(/^\+/, '')
  return rows.filter(c => c.name.toLowerCase().includes(q) || (/^\d+$/.test(digits) && c.dial.startsWith(digits)) || c.iso2.toLowerCase() === q)
}

/** The picker's starting country: the phone's own region when we know it, otherwise Iraq. */
export function defaultRegion(deviceRegion: string | null | undefined, rows: readonly Country[], fallback = 'IQ'): string {
  const r = String(deviceRegion ?? '').toUpperCase()
  return rows.some(c => c.iso2 === r) ? r : fallback
}

/** "+9647501234567" → "+964 750 123 4567" (national digits in groups of three, the last group 1 to 4 digits). Anything unexpected comes back unchanged. */
export function prettyNumber(e164: string): string {
  const sp = splitCountry(e164)
  if (!sp) return e164
  const groups: string[] = []
  let rest = sp.national
  while (rest.length > 4) { groups.push(rest.slice(0, 3)); rest = rest.slice(3) }
  if (rest) groups.push(rest)
  return `+${sp.calling} ${groups.join(' ')}`.trim()
}

export type PhoneCheck =
  | { readonly ok: true; readonly e164: string; readonly pretty: string }
  | { readonly ok: false; readonly code: 'empty' | 'invalid' | 'not_mobile' }

/** What was typed + the chosen country → a number we can send, or why not. "0750 123 4567", "+964…", "00964…" and Arabic-Indic digits all work. */
export function checkPhone(raw: string, region: string): PhoneCheck {
  if (raw.trim().length === 0) return { ok: false, code: 'empty' }
  const p = appNumberParser(raw, region)
  if (!p) return { ok: false, code: 'invalid' }
  if (!p.mobile) return { ok: false, code: 'not_mobile' }
  return { ok: true, e164: p.e164, pretty: prettyNumber(p.e164) }
}

export const phoneMsg = (code: 'empty' | 'invalid' | 'not_mobile'): Msg => ({
  key: code === 'empty' ? 'signup.phone.err.empty' : code === 'not_mobile' ? 'signup.phone.err.not_mobile' : 'signup.phone.err.invalid',
})

/** A number or a username inside a sentence of another direction keeps its own order: wrapped in left-to-right isolates (U+2066 … U+2069). */
export const isolateLtr = (s: string): string => `\u2066${s}\u2069`
