/* =========================================================
   The full-screen viewer's and the page dots' new lines (media viewer
   brief, 2026-12-26). ENGLISH ONLY, BY THE OWNER'S CHOICE ("we don't need
   translation for now"): Arabic and Sorani readers see the English line.
   The catalog gate counts the gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs), so a translator adds
   `ar` / `ckb` to a row later without touching a screen.
   The viewer's older lines (close, counter, zoom hint) stay in the app
   catalogs, translated.
   ========================================================= */
export type MediaViewerLang = 'en' | 'ar' | 'ckb'
type Row = { en: string; ar?: string; ckb?: string }

export const MEDIA_VIEWER_STRINGS = {
  'mediaViewer.countChip': { en: '{{current}}/{{total}}' },
  'mediaViewer.openPhoto': { en: 'Open photo {{current}} of {{total}}' },
  'mediaViewer.openVideo': { en: 'Open video {{current}} of {{total}}' },
  'mediaViewer.openOnePhoto': { en: 'Open photo' },
  'mediaViewer.openOneVideo': { en: 'Open video' },
  'mediaViewer.openProfilePhoto': { en: 'Open profile photo' },
  'mediaViewer.openCover': { en: 'Open cover photo' },
  'mediaViewer.loadFailed': { en: "This picture couldn't load." },
  'mediaViewer.retry': { en: 'Retry' },
  'mediaViewer.previousItem': { en: 'Previous' },
  'mediaViewer.nextItem': { en: 'Next' },
} as const satisfies Record<string, Row>

export type MediaViewerKey = keyof typeof MEDIA_VIEWER_STRINGS

export function mediaViewerLang(language: string | null | undefined): MediaViewerLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  return 'en'
}

/** The line in `lang` (English while that language has none), with {{placeholders}} filled. */
export function mvt(lang: MediaViewerLang, key: MediaViewerKey, params?: Record<string, string | number>): string {
  const row = MEDIA_VIEWER_STRINGS[key] as Row
  const s = row[lang] ?? row.en
  return params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s
}
