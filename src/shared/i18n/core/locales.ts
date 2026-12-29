/* =========================================================
   Locale registry — the ONE list of languages the product speaks.

   Adding a language is one entry here plus a catalog (and the catalog lint then demands every key and every plural
   form for it). Pure: no React, no React Native, no Intl. The web client uses a generated copy of this folder
   (nibras-web: `npm run i18n:sync`), so mobile and web cannot disagree about a language's direction, plural forms
   or default digits.

   Kurmanji (`kmr`, Latin script, left-to-right) is not in the registry yet: it ships when its catalogs are reviewed
   (owner decision 1 of the localization brief). The plural rules already know it (i18n/plural.ts).
   ========================================================= */

export type LocaleCode = 'en' | 'ar' | 'ckb'
export type Direction = 'ltr' | 'rtl'
export type DigitFamily = 'latn' | 'arab'
/** The value the server stores in `appearance.language`. */
export type WireLanguage = 'EN' | 'AR' | 'KU'

export interface LocaleInfo {
  code: LocaleCode
  /** Tag for `lang` attributes, Intl and the X-App-Language / Accept-Language headers. */
  bcp47: string
  /** `appearance.language` on the account. */
  wire: WireLanguage
  /** Always shown in its own script, never as a flag. Native speakers proofread these. */
  nativeName: string
  /** The name in English — for a screen reader's hint beside the native name, never instead of it. */
  englishName: string
  dir: Direction
  script: 'Latn' | 'Arab'
  /** Owner decision 6. Display only: stored and transmitted numbers are always ASCII. */
  defaultDigits: DigitFamily
  /** Plural categories every catalog of this language MUST provide (Arabic has six). */
  pluralCategories: readonly string[]
  /** Used only when a string is missing. Missing strings fail the catalog test; they are never shipped on purpose. */
  fallback: readonly LocaleCode[]
}

export const LOCALES: Readonly<Record<LocaleCode, LocaleInfo>> = {
  en: {
    code: 'en', bcp47: 'en', wire: 'EN', nativeName: 'English', englishName: 'English',
    dir: 'ltr', script: 'Latn', defaultDigits: 'latn', pluralCategories: ['one', 'other'], fallback: [],
  },
  ar: {
    code: 'ar', bcp47: 'ar', wire: 'AR', nativeName: 'العربية', englishName: 'Arabic',
    dir: 'rtl', script: 'Arab', defaultDigits: 'latn',
    pluralCategories: ['zero', 'one', 'two', 'few', 'many', 'other'], fallback: ['en'],
  },
  ckb: {
    /* The native name is the brief's proposal and what the web already shows; a native speaker confirms it. */
    code: 'ckb', bcp47: 'ckb', wire: 'KU', nativeName: 'کوردی (سۆرانی)', englishName: 'Kurdish (Sorani)',
    dir: 'rtl', script: 'Arab', defaultDigits: 'arab', pluralCategories: ['one', 'other'], fallback: ['en'],
  },
}

export const SUPPORTED: readonly LocaleCode[] = ['en', 'ar', 'ckb']

export function isLocaleCode(v: unknown): v is LocaleCode {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(LOCALES, v)
}

export function directionOf(code: LocaleCode): Direction {
  return LOCALES[code].dir
}

/** `appearance.language` → locale. Unknown or empty → null (the caller decides the fallback). */
export function localeFromWire(wire: string | null | undefined): LocaleCode | null {
  const w = String(wire ?? '').trim().toUpperCase()
  for (const code of SUPPORTED) if (LOCALES[code].wire === w) return code
  return null
}

export function wireOf(code: LocaleCode): WireLanguage {
  return LOCALES[code].wire
}

const parts = (tag: string): string[] => String(tag).replace(/_/g, '-').toLowerCase().split('-')

/**
 * A device or browser language tag → a supported locale, or null.
 *
 * `ku` alone is AMBIGUOUS — it is Kurmanji as often as Sorani — so it matches nothing: only `ckb`, or `ku` with the
 * Arabic script subtag (`ku-Arab`, `ku-Arab-IQ`), counts as Sorani. A region is not enough (`ku-IQ` is used for both).
 */
export function matchLocale(tag: string | null | undefined): LocaleCode | null {
  if (!tag) return null
  const p = parts(tag)
  const lang = p[0]
  if (lang === 'en') return 'en'
  if (lang === 'ar') return 'ar'
  if (lang === 'ckb') return 'ckb'
  if (lang === 'ku' && p.includes('arab')) return 'ckb'
  return null
}

/** True for a Kurdish tag that does not say which Kurdish: the language chooser has to ask. */
export function isAmbiguousKurdish(tag: string | null | undefined): boolean {
  if (!tag) return false
  const p = parts(tag)
  return p[0] === 'ku' && !p.includes('arab') && !p.includes('latn')
}

/** First supported language in a preference list (device or browser order), else `fallback`. */
export function resolveLocale(input: string | readonly string[] | null | undefined, fallback: LocaleCode = 'en'): LocaleCode {
  const list = typeof input === 'string' ? [input] : input ?? []
  for (const raw of list) {
    const hit = matchLocale(raw)
    if (hit) return hit
  }
  return fallback
}

/**
 * Which language the app speaks (brief §3.2): the choice made IN THE APP on this device wins, then the account's
 * preference, then the device language, then English.
 */
export function pickLocale(src: {
  deviceChoice?: string | null
  account?: string | null
  deviceTags?: readonly string[] | null
}): { locale: LocaleCode; from: 'choice' | 'account' | 'device' | 'default' } {
  if (isLocaleCode(src.deviceChoice)) return { locale: src.deviceChoice, from: 'choice' }
  const acct = isLocaleCode(src.account) ? src.account : localeFromWire(src.account)
  if (acct) return { locale: acct, from: 'account' }
  for (const tag of src.deviceTags ?? []) {
    const hit = matchLocale(tag)
    if (hit) return { locale: hit, from: 'device' }
  }
  return { locale: 'en', from: 'default' }
}
