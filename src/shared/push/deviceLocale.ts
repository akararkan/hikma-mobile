/* The language the SERVER renders push text in (contract §4: en | ar | ckb | kmr). Anything else (a device locale such as
   "tr" or "en-US") falls back to English — pure, so it is unit-tested; pushNotify.ts supplies the live i18n language. */
const SERVER_LOCALES = ['en', 'ar', 'ckb', 'kmr']

export function toServerLocale(lang: string | null | undefined): string {
  const l = String(lang || 'en').toLowerCase().split(/[-_]/)[0]
  return SERVER_LOCALES.includes(l) ? l : 'en'
}
