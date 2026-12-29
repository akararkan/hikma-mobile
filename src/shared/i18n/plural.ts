/* =========================================================
   Plural categories (CLDR) for the app's languages — pure, no Intl
   dependency (Hermes' Intl.PluralRules is not guaranteed for `ckb`).

     en   one · other
     ar   zero · one · two · few · many · other      (six forms)
     ckb  one · other                                (Sorani)
     kmr  one · other                                (Kurmanji — no locale file yet, ready for it)

   A plural message is a nested object in the locale files:
     notif: { actors: { more: { one: '…', other: '…' } } }
   and `pluralKey(base, n, lang)` appends the category to the base key.
   ========================================================= */

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

export const PLURAL_CATEGORIES: readonly PluralCategory[] = ['zero', 'one', 'two', 'few', 'many', 'other']

/** The categories each language REQUIRES (the i18n test enforces them). */
export const REQUIRED_FORMS: Readonly<Record<string, readonly PluralCategory[]>> = {
  en: ['one', 'other'],
  ar: ['zero', 'one', 'two', 'few', 'many', 'other'],
  ckb: ['one', 'other'],
  kmr: ['one', 'other'],
}

export function pluralCategory(lang: string, count: number): PluralCategory {
  const n = Math.abs(Math.trunc(Number(count) || 0))
  if (lang === 'ar') {
    if (n === 0) return 'zero'
    if (n === 1) return 'one'
    if (n === 2) return 'two'
    const r = n % 100
    if (r >= 3 && r <= 10) return 'few'
    if (r >= 11 && r <= 99) return 'many'
    return 'other'
  }
  return n === 1 ? 'one' : 'other'
}

export function pluralKey(base: string, count: number, lang: string): string {
  return `${base}.${pluralCategory(lang, count)}`
}
