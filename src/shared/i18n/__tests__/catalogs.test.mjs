/* The catalog quality gate, on the REAL strings (localization brief §3.7): the i18next catalogs and the per-feature
   tables that live beside their screens. Errors fail the build; a warning fails too unless it is on the reviewed
   list below — so a new warning is looked at once, not forever.

     error  missing key · missing plural form · missing, renamed or extra placeholder · empty string ·
            bidi override character · Arabic ك ي ى in Sorani · Persian/Kurdish ک ی in Arabic
     warn   same as English · extended digits (۰-۹) or mixed digit families · stray spaces · key English lacks

   This says the catalogs are WELL-FORMED. It does not say the Arabic and Sorani are good: they are drafts until a
   native speaker has reviewed them.
   Run: npm run test:i18n */
import test from 'node:test'
import assert from 'node:assert/strict'
import en from '../locales/en.ts'
import ar from '../locales/ar.ts'
import ckb from '../locales/ckb.ts'
import { flattenCatalog, lintCatalogs, formatFindings } from '../core/index.ts'
import { REEL_TEXT, REEL_ERRORS } from '../../../features/reels/lib/viewerStrings.ts'
import { SEARCH_STRINGS, PLURAL_STRINGS } from '../../../features/search/lib/strings.ts'
import { ACTIVITY_STRINGS, ACTIVITY_PLURALS } from '../../../features/activity/lib/strings.ts'
import { MANAGE_STRINGS, MANAGE_PLURALS } from '../../../features/activity/lib/manageStrings.ts'
import { MEDIA_VIEWER_STRINGS } from '../../lib/mediaViewerStrings.ts'
import { SIGNUP_STRINGS, SIGNUP_PLURALS } from '../../../features/signup/lib/strings.ts'
import { ONBOARDING_STRINGS, ONBOARDING_PLURALS, TOPIC_LABELS } from '../../../features/signup/lib/onboardingStrings.ts'
import { GUEST_STRINGS, GUEST_PLURALS } from '../../../features/guest/lib/strings.ts'
import { OWNER_GUEST_STRINGS } from '../../../features/guest/lib/ownerStrings.ts'
import { UPDATE_STRINGS } from '../../../features/update/lib/strings.ts'
import { TEXTMOD_STRINGS } from '../../../features/textmod/strings.ts'
import { POST_STRINGS, POST_PLURALS } from '../../../features/posts/lib/strings.ts'

/* Kurmanji is carried by two feature tables although the app does not offer it yet; lint what is there. */
const EXTRA = { pluralCategories: { kmr: ['one', 'other'] }, scripts: { kmr: 'Latn' } }

/** `{ key: { en, ar, … } }` rows → `{ en: { key }, ar: { key }, … }` (plural rows become key_one, key_other, …). */
function fromRows(rows) {
  const out = {}
  for (const [key, row] of Object.entries(rows)) {
    for (const [lang, value] of Object.entries(row)) Object.assign((out[lang] ??= {}), flattenCatalog({ [key]: value }))
  }
  return out
}
const perLanguage = (table) => Object.fromEntries(Object.entries(table).map(([lang, cat]) => [lang, flattenCatalog(cat)]))

const SETS = {
  'app catalogs (i18n/locales)': { en: flattenCatalog(en), ar: flattenCatalog(ar), ckb: flattenCatalog(ckb) },
  'reels viewer (REEL_TEXT)': perLanguage(REEL_TEXT),
  'reels errors (REEL_ERRORS)': fromRows(REEL_ERRORS),
  'search (SEARCH_STRINGS)': fromRows(SEARCH_STRINGS),
  'search counts (PLURAL_STRINGS)': fromRows(PLURAL_STRINGS),
  /* English only by the owner's choice (2026-12-26); empty ar/ckb make the gap visible and counted below. */
  'your activity (ACTIVITY_STRINGS)': { ar: {}, ckb: {}, ...fromRows(ACTIVITY_STRINGS) },
  'your activity counts (ACTIVITY_PLURALS)': { ar: {}, ckb: {}, ...fromRows(ACTIVITY_PLURALS) },
  /* Your activity, manage page (Posts / Comments / Likes; docs/activity-manage): English only by the same choice. */
  'activity manage (MANAGE_STRINGS)': { ar: {}, ckb: {}, ...fromRows(MANAGE_STRINGS) },
  'activity manage counts (MANAGE_PLURALS)': { ar: {}, ckb: {}, ...fromRows(MANAGE_PLURALS) },
  /* Media viewer + dots (docs/media/BRIEF.md): English only by the same choice. */
  'media viewer (MEDIA_VIEWER_STRINGS)': { ar: {}, ckb: {}, ...fromRows(MEDIA_VIEWER_STRINGS) },
  /* Create account, steps 1 to 6 (docs/signup): English only by the same choice. */
  'create account (SIGNUP_STRINGS)': { ar: {}, ckb: {}, ...fromRows(SIGNUP_STRINGS) },
  'create account counts (SIGNUP_PLURALS)': { ar: {}, ckb: {}, ...fromRows(SIGNUP_PLURALS) },
  /* Create account, steps 7 to 11 (interests, photo, contacts, follow, notifications) and their Settings screens: English only by the same choice. */
  'create account steps 7-11 (ONBOARDING_STRINGS)': { ar: {}, ckb: {}, ...fromRows(ONBOARDING_STRINGS) },
  'create account steps 7-11 counts (ONBOARDING_PLURALS)': { ar: {}, ckb: {}, ...fromRows(ONBOARDING_PLURALS) },
  'interest topics (TOPIC_LABELS)': { ar: {}, ckb: {}, ...fromRows(TOPIC_LABELS) },
  /* Guest mode (docs/guest): the gate sheet, the nudge, the guest screens. English only by the same choice. */
  'guest mode (GUEST_STRINGS)': { ar: {}, ckb: {}, ...fromRows(GUEST_STRINGS) },
  'guest mode counts (GUEST_PLURALS)': { ar: {}, ckb: {}, ...fromRows(GUEST_PLURALS) },
  /* Guest mode, owners: the two Privacy switches and the one-time notice. English only by the same choice. */
  'guest mode owners (OWNER_GUEST_STRINGS)': { ar: {}, ckb: {}, ...fromRows(OWNER_GUEST_STRINGS) },
  /* App update prompts (docs/update): the soft sheet, the force screen, Settings rows. English only by the same choice. */
  'app update prompts (UPDATE_STRINGS)': { ar: {}, ckb: {}, ...fromRows(UPDATE_STRINGS) },
  /* Text moderation v2 (docs/moderation): the nudge, the cover, hold and block notes, the decisions screen. English only by the same choice. */
  'text moderation (TEXTMOD_STRINGS)': { ar: {}, ckb: {}, ...fromRows(TEXTMOD_STRINGS) },
  /* Edit and delete your own posts (docs/post-actions): menus, confirms, the edit screen, Recently deleted. English only by the same choice. */
  'post actions (POST_STRINGS)': { ar: {}, ckb: {}, ...fromRows(POST_STRINGS) },
  'post actions counts (POST_PLURALS)': { ar: {}, ckb: {}, ...fromRows(POST_PLURALS) },
}

/* Reviewed warnings: `set|locale|key|message start`. Keep this list short and explain each entry. */
const REVIEWED = new Set([
  // an example address is the same in every language
  'app catalogs (i18n/locales)|ar|auth.identifierPlaceholder|Looks untranslated',
  'app catalogs (i18n/locales)|ckb|auth.identifierPlaceholder|Looks untranslated',
  // "Reels" is the product's own word in Kurmanji too (same decision as the reels viewer table)
  'search (SEARCH_STRINGS)|kmr|search.tab.reels|Looks untranslated',
])
const isReviewed = (set, f) => [...REVIEWED].some(r => `${set}|${f.locale}|${f.key}|${f.message}`.startsWith(r))

/* KNOWN GAPS — messages that exist in English only and so are SHOWN IN ENGLISH to Arabic and Sorani readers today.
   Found when this gate was added (December 2026); recorded here so the suite stays usable while the strings are
   written and reviewed. The count is exact: a new gap fails, and closing one fails until this number is lowered —
   so the list can only shrink. The target is an empty object. */
const KNOWN_MISSING = {
  'search (SEARCH_STRINGS)': { ar: 36, ckb: 36, kmr: 36 },
  /* Your activity: English only until the owner asks for translations (2026-12-26). */
  'your activity (ACTIVITY_STRINGS)': { ar: 94, ckb: 94 },   // +2: Most engaged, the type group (sort/filter, 2026-12-26)
  'your activity counts (ACTIVITY_PLURALS)': { ar: 3, ckb: 3 },
  /* Your activity, manage page: English only until the owner asks for translations (decision D13). */
  'activity manage (MANAGE_STRINGS)': { ar: 83, ckb: 83 },
  'activity manage counts (MANAGE_PLURALS)': { ar: 11, ckb: 11 },
  'media viewer (MEDIA_VIEWER_STRINGS)': { ar: 11, ckb: 11 },
  /* Create account (steps 1 to 6): English only until the owner asks for translations (2026-12-26). */
  'create account (SIGNUP_STRINGS)': { ar: 150, ckb: 150 },
  'create account counts (SIGNUP_PLURALS)': { ar: 4, ckb: 4 },
  /* Steps 7 to 11 and Settings (contacts, what I want to see): English only until the owner asks for translations. */
  'create account steps 7-11 (ONBOARDING_STRINGS)': { ar: 130, ckb: 130 },
  'create account steps 7-11 counts (ONBOARDING_PLURALS)': { ar: 8, ckb: 8 },
  'interest topics (TOPIC_LABELS)': { ar: 24, ckb: 24 },
  /* Guest mode (browse without an account): English only until the owner asks for translations (2026-12-26 rule, kept 2026-12-29). */
  'guest mode (GUEST_STRINGS)': { ar: 97, ckb: 97 },
  'guest mode counts (GUEST_PLURALS)': { ar: 4, ckb: 4 },
  'guest mode owners (OWNER_GUEST_STRINGS)': { ar: 15, ckb: 15 },
  /* App update prompts: English only until the owner asks for translations. */
  'app update prompts (UPDATE_STRINGS)': { ar: 29, ckb: 29 },
  /* Text moderation v2: English only until the owner asks for translations. */
  'text moderation (TEXTMOD_STRINGS)': { ar: 56, ckb: 56 },
  /* Edit and delete your own posts: English only until the owner asks for translations. */
  'post actions (POST_STRINGS)': { ar: 93, ckb: 93 },
  'post actions counts (POST_PLURALS)': { ar: 2, ckb: 2 },
}

for (const [name, cats] of Object.entries(SETS)) {
  test(`catalog lint — ${name}: no errors, no unreviewed warnings`, () => {
    assert.ok(Object.keys(cats.en ?? {}).length > 0, 'the set is not empty')
    const found = lintCatalogs(cats, EXTRA)
    const isMissing = (f) => f.level === 'error' && f.message.startsWith('Missing key')
    const errors = found.filter(f => f.level === 'error' && !isMissing(f))
    const warnings = found.filter(f => f.level === 'warn' && !isReviewed(name, f))
    assert.equal(errors.length, 0, `${errors.length} error(s):\n${formatFindings(errors)}`)
    assert.equal(warnings.length, 0, `${warnings.length} unreviewed warning(s):\n${formatFindings(warnings)}`)

    const missing = {}
    for (const f of found.filter(isMissing)) missing[f.locale] = (missing[f.locale] ?? 0) + 1
    assert.deepEqual(missing, KNOWN_MISSING[name] ?? {},
      `missing translations changed — new gaps must be filled, closed gaps must lower KNOWN_MISSING:\n${formatFindings(found.filter(isMissing), 12)}`)
  })
}

test('catalog lint: the three app languages carry the same number of messages', () => {
  const stems = (cat) => new Set(Object.keys(cat).map(k => k.replace(/_(zero|one|two|few|many|other)$/, ''))).size
  const app = SETS['app catalogs (i18n/locales)']
  assert.equal(stems(app.ar), stems(app.en))
  assert.equal(stems(app.ckb), stems(app.en))
})
