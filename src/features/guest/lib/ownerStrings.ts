/* =========================================================
   Guest mode, owners (docs/guest/BRIEF.md 5.2): the two switches in
   Settings > Privacy and the one-time notice.

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26). Same row format as
   lib/strings.ts: the catalog gate (shared/i18n/__tests__/catalogs.test.mjs)
   counts the missing ar / ckb lines exactly.
   ========================================================= */
import { guestLang, type GuestLang } from './strings.ts'

type Row = { en: string; ar?: string; ckb?: string; kmr?: string }

export const OWNER_GUEST_STRINGS = {
  /* ---- Settings > Privacy ---- */
  'group.title': { en: 'People who are not signed in' },
  'guest.title': { en: 'Show my profile and posts to people who aren’t signed in' },
  'guest.subtitle': { en: 'Anyone with a link can open your public profile and posts' },
  'search.title': { en: 'Let search engines show my profile and posts' },
  'search.subtitle': { en: 'Search engines such as Google can list your public profile and posts' },
  'search.needsGuest': { en: 'Turn on the first switch to use this one.' },
  'private.note': { en: 'Private accounts are never shown to people who aren’t signed in' },
  'timing': { en: 'Takes effect within a minute' },
  'loadError': { en: 'Could not load these settings. Tap to try again.' },
  'saveError': { en: 'Could not change that setting.' },
  'search.row': { en: 'Search engines and people who aren’t signed in' },

  /* ---- the one-time notice (BRIEF 5.2) ---- */
  'notice.title': { en: 'Your public profile' },
  'notice.text': { en: 'People who aren’t signed in can now see your public profile and posts. Change this in Settings.' },
  'notice.open': { en: 'Open settings' },
  'notice.gotIt': { en: 'Got it' },
} as const satisfies Record<string, Row>

export type OwnerKey = keyof typeof OWNER_GUEST_STRINGS

export function ownerText(lang: GuestLang, key: OwnerKey): string {
  const row: Row = OWNER_GUEST_STRINGS[key]
  return (lang !== 'en' ? row[lang] : undefined) ?? row.en
}

/** The owner texts in the app's current language (English until translations are added). */
export function ownerTextFor(language: string | null | undefined, key: OwnerKey): string {
  return ownerText(guestLang(language), key)
}
