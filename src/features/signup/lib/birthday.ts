/* =========================================================
   Step 4 helpers: three boxes (day, month, year) → one date.

   Pure. Digits may be Latin, Arabic-Indic or Persian. The server
   decides the age on the UTC date; this only catches typos before
   the call. An under-13 date is NOT refused here: it is sent, so the
   server can apply the 24-hour block to the number and the device
   (a screen that stopped locally would leave the person free to retry
   with another date). The date is never kept, logged or shown again.
   ========================================================= */
import { checkBirthDate } from '@nibras/signup-core'
import type { Msg } from './errors.ts'

const ARABIC_INDIC = 0x0660, PERSIAN = 0x06f0
/** Latin digits only; every other character is dropped. */
export function digitsOnly(s: string): string {
  let out = ''
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c >= 48 && c <= 57) out += ch
    else if (c >= ARABIC_INDIC && c <= ARABIC_INDIC + 9) out += String.fromCharCode(48 + c - ARABIC_INDIC)
    else if (c >= PERSIAN && c <= PERSIAN + 9) out += String.fromCharCode(48 + c - PERSIAN)
  }
  return out
}

/** Today's date on the UTC clock, as the server counts it ('YYYY-MM-DD'). */
export const todayUtc = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 10)

export type BirthCheck =
  | { readonly ok: true; readonly iso: string }
  | { readonly ok: false; readonly code: 'incomplete' | 'invalid_date' | 'future' | 'too_old' }

export function checkBirthParts(day: string, month: string, year: string, nowMs: number): BirthCheck {
  const d = digitsOnly(day), m = digitsOnly(month), y = digitsOnly(year)
  if (d.length === 0 || m.length === 0 || y.length !== 4) return { ok: false, code: 'incomplete' }
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const r = checkBirthDate(iso, todayUtc(nowMs))
  if (r.ok) return { ok: true, iso }
  if (r.code === 'too_young') return { ok: true, iso }          // the server answers this one (see the header)
  return { ok: false, code: r.code === 'future' || r.code === 'too_old' ? r.code : 'invalid_date' }
}

export const birthMsg = (code: 'incomplete' | 'invalid_date' | 'future' | 'too_old'): Msg => ({ key: `signup.birthday.err.${code}` })
