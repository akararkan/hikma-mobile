/* =========================================================
   The language chosen IN THE APP, on THIS device.

   Precedence (localization brief §3.2, core/locales `pickLocale`):

     1. the choice made in the app on this device      ← this module
     2. the account's `appearance.language`             (ThemeProvider)
     3. the device language                             (`ku` alone is ambiguous and matches nothing)
     4. English

   The choice is a device fact: it is what lets the sign-in and sign-up screens speak the user's language before
   there is an account to ask, and it is why signing in does not flip the app to another language a few seconds
   after the user picked one. It is written by the first-run chooser (LanguageChooserScreen) and by
   Settings → Language, which also saves the account's value as before.

   `confirmed` is separate from the choice: the chooser applies a tap at once (the screen re-renders in that
   language and direction) but only stops appearing once the user presses Continue.

   Synchronous storage, so the first frame is already right.
   ========================================================= */
import React from 'react'
import { storage } from '@/shared/storage/storage'
import { getLocales } from '@/shared/device/localization'
import { isAmbiguousKurdish, isLocaleCode, pickLocale, wireOf } from './core/locales.ts'
import type { LocaleCode, WireLanguage } from './core/locales.ts'

const CHOICE_KEY = 'nibras_lang_choice'
const CONFIRMED_KEY = 'nibras_lang_confirmed'

interface Snapshot { choice: LocaleCode | null; confirmed: boolean }

function read(): Snapshot {
  try {
    const raw = storage.getItem(CHOICE_KEY)
    return { choice: isLocaleCode(raw) ? raw : null, confirmed: storage.getItem(CONFIRMED_KEY) === '1' }
  } catch {
    return { choice: null, confirmed: false }
  }
}

/* A frozen box replaced only on change: useSyncExternalStore compares snapshots by identity. */
let current: Snapshot = read()
const listeners = new Set<() => void>()
const emit = () => { listeners.forEach(fn => { try { fn() } catch { /* one bad listener must not stop the rest */ } }) }

export function getLanguageChoice(): LocaleCode | null { return current.choice }
export function isLanguageConfirmed(): boolean { return current.confirmed }

/** Save the language picked in the app. `confirm` also retires the first-run chooser. */
export function setLanguageChoice(code: LocaleCode, opts: { confirm?: boolean } = {}): void {
  const confirmed = current.confirmed || !!opts.confirm
  if (current.choice === code && current.confirmed === confirmed) return
  current = { choice: code, confirmed }
  try {
    storage.setItem(CHOICE_KEY, code)
    if (confirmed) storage.setItem(CONFIRMED_KEY, '1')
  } catch { /* the in-memory value still applies for this run */ }
  emit()
}

export function subscribeLanguageChoice(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

const snapshot = (): Snapshot => current

/** Re-renders the caller when the device's language choice changes. */
export function useLanguageChoice(): Snapshot {
  return React.useSyncExternalStore(subscribeLanguageChoice, snapshot, snapshot)
}

/** The device's language list as BCP 47 tags, most preferred first. Never throws. */
export function deviceLanguageTags(): string[] {
  try {
    return getLocales().map(l => String(l?.languageTag || l?.languageCode || '')).filter(Boolean)
  } catch {
    return []
  }
}

/** The device says "Kurdish" without saying which one, so the chooser must not pre-select a Kurdish for the user. */
export function deviceKurdishIsAmbiguous(): boolean {
  return isAmbiguousKurdish(deviceLanguageTags()[0])
}

/** The language the app speaks: choice → account → device → English. `account` is null when no account block is known. */
export function effectiveLocale(account: string | null, choice: LocaleCode | null = current.choice): LocaleCode {
  return pickLocale({ deviceChoice: choice, account, deviceTags: deviceLanguageTags() }).locale
}

/** The same answer as the wire value the theme carries (`EN | AR | KU`). */
export function effectiveWireLanguage(account: string | null, choice: LocaleCode | null = current.choice): WireLanguage {
  return wireOf(effectiveLocale(account, choice))
}
