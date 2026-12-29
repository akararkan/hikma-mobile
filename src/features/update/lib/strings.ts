/* =========================================================
   Update prompts: every string the soft sheet, the force screen,
   the Settings row and About show (docs/update/BRIEF.md 4.9).

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need
   translation for now"). Arabic, Sorani and Kurmanji readers see the
   English line. The catalog gate counts these gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs), so a translator can add
   `ar` / `ckb` / `kmr` to a row later without touching a screen.
   The keys are the brief's own (`update.title`, `update.cta`, ...);
   the web keys (`update.web*`) belong to the web app, not here.
   ========================================================= */
export type UpdateLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }

export const UPDATE_STRINGS = {
  'update.title': { en: 'A new version of Nibras is ready' },
  'update.titleForce': { en: 'Please update to keep using Nibras' },
  'update.version': { en: 'Version {{version}}' },
  'update.cta': { en: 'Update' },
  'update.later': { en: 'Later' },
  'update.skip': { en: 'Skip this version' },
  'update.deadline': { en: 'Required from {{date}}' },
  'update.opening': { en: 'Opening…' },
  'update.downloading': { en: 'Downloading {{percent}}%' },
  'update.ready': { en: 'Update ready' },
  'update.restart': { en: 'Restart' },
  'update.reasonMin': { en: 'This version is no longer supported.' },
  'update.reasonBlocked': { en: 'This version has a problem that we fixed in the new one.' },
  'update.reasonOs': { en: 'The newest Nibras needs a newer system version than your phone has.' },
  'update.reasonStore': { en: 'The new version is being published. Please try again in a few minutes.' },
  'update.checkAgain': { en: 'Check again' },
  'update.help': { en: 'Need help?' },
  'update.offline': { en: 'Connect to the internet to update' },
  'update.settingsRow': { en: 'Update available · Version {{version}}' },
  'update.checkNow': { en: 'Check for updates' },
  'update.latest': { en: 'You have the latest version' },
  'update.checkFailed': { en: 'Could not check. Try again later.' },
  /* Not in the brief's table, needed by the screens. */
  'update.storeFail': { en: 'Could not open the store.' },
  'update.checking': { en: 'Checking…' },
  'update.aboutVersion': { en: 'Version {{version}} (build {{build}})' },
  'update.aboutVersionNoBuild': { en: 'Version {{version}}' },
  'update.logo': { en: 'Nibras' },
  'update.progress': { en: 'Update download progress' },
  'update.settingsHint': { en: 'Opens the update details' },
} as const satisfies Record<string, Row>

export type UpdateKey = keyof typeof UPDATE_STRINGS

export function updateLang(language: string | null | undefined): UpdateLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function ut(lang: UpdateLang, key: UpdateKey, params?: Record<string, string | number>): string {
  const row = UPDATE_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}
