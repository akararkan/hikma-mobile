/* =========================================================
   Plural categories (CLDR) for the app's four languages.

   Hermes' Intl does not reliably ship Intl.PluralRules (it is
   absent on older engines and partial on some Android builds),
   so the rules are written out here — they are short and fixed
   by CLDR for these locales:

     ar   zero (0) · one (1) · two (2) · few (n%100 = 3..10)
          · many (n%100 = 11..99) · other
     ckb  one (1) · other          (Central Kurdish / Sorani)
     kmr  one (1) · other          (Kurmanji)
     en   one (1) · other

   Non-integers (and compact counts like "12.4K") are `other`
   in all four. Pure — `node --test`.
   ========================================================= */
export type PluralLang = 'en' | 'ar' | 'ckb' | 'kmr'
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

export function pluralCategory(lang: string | null | undefined, n: number | null | undefined): PluralCategory {
  const v = Number(n)
  if (!Number.isFinite(v)) return 'other'
  const abs = Math.abs(v)
  const integer = Number.isInteger(abs)
  switch (String(lang || 'en').toLowerCase()) {
    case 'ar': {
      if (!integer) return 'other'
      if (abs === 0) return 'zero'
      if (abs === 1) return 'one'
      if (abs === 2) return 'two'
      const m = abs % 100
      if (m >= 3 && m <= 10) return 'few'
      if (m >= 11 && m <= 99) return 'many'
      return 'other'
    }
    default:
      return integer && abs === 1 ? 'one' : 'other'
  }
}

/** Forms for one string in one language. `other` is required; missing categories fall back to it. */
export type PluralForms = Partial<Record<PluralCategory, string>> & { other: string }

/** The form for `n`, with `{count}` replaced by `display` (e.g. a locale-formatted or compact number). */
export function pluralize(lang: string | null | undefined, n: number | null | undefined, forms: PluralForms, display?: string | number): string {
  const cat = pluralCategory(lang, n)
  const tpl = forms[cat] ?? forms.other
  return tpl.replace(/\{count\}/g, String(display ?? n ?? 0))
}
