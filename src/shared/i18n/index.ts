/* =========================================================
   i18next + react-i18next — Sorani Kurdish / Arabic / English.

   The app's CONTENT language is the server-stored
   `appearance.language` (EN | AR | KU), resolved into the
   theme by ThemeProvider. i18n follows that single source
   rather than keeping its own: <I18nSync/> pushes theme
   language → i18next, so the strings and the layout direction
   can never disagree.

   RTL RULES. Direction is derived from the same language by
   ThemeProvider (`dir` on the theme; every component uses
   logical properties), so nothing here flips layout. `isRtl()`
   is exported for the few places that need to know without a
   theme in scope.

   First paint: the language chosen in the app on this device,
   else the device locale (i18n/languageChoice.ts), until the
   account's preference loads.
   ========================================================= */
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from '@/shared/i18n/locales/en'
import ar from '@/shared/i18n/locales/ar'
import ckb from '@/shared/i18n/locales/ckb'
import { LOCALES, isLocaleCode, localeFromWire } from './core/locales.ts'
import type { LocaleCode } from './core/locales.ts'
import { effectiveLocale } from './languageChoice.ts'

/** The languages the app speaks — the registry's list (core/locales.ts), not a second copy. */
export type AppLanguage = LocaleCode

/** Wire value (`appearance.language`) → i18next code. */
export function languageFromWire(wire: string | null | undefined): AppLanguage {
  return localeFromWire(wire) ?? 'en'
}

export function isRtl(lang: AppLanguage = i18n.language as AppLanguage): boolean {
  return isLocaleCode(lang) && LOCALES[lang].dir === 'rtl'
}

/* First paint, before any account block is known: the language chosen in the app on this device, else the device
   language, else English. A device set to plain `ku` is NOT assumed to be Sorani (it is Kurmanji as often); the
   first-run chooser asks. */
function deviceLanguage(): AppLanguage {
  return effectiveLocale(null)
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar },
    ckb: { translation: ckb },
  },
  lng: deviceLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },   // React already escapes
  returnNull: false,
  initAsync: false,                         // bundled resources — init is synchronous
})

export default i18n
