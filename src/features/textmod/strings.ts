/* =========================================================
   Text moderation v2: every string the nudge sheet, the "may be hurtful" cover, the hold and block notes,
   the care card and the Settings > Safety decisions screen show (docs/moderation/BRIEF.md 4.9, DESIGN.md 9).

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need translation for now"). Arabic, Sorani and
   Kurmanji readers see the English line. The catalog gate counts these gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs), so a translator can add `ar` / `ckb` / `kmr` to a row later
   without touching a screen. The first 24 keys are the brief's own; the rest are the decisions screen.

   NEVER put a word, a reason, a score or a language in here: the app does not know why something was
   limited, and it must never say.
   ========================================================= */
export type TextmodLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }

export const TEXTMOD_STRINGS = {
  /* ---- the 24 keys of DESIGN.md section 9 ---- */
  'mod.nudgeTitle': { en: 'This may hurt someone' },
  'mod.nudgeBody': { en: 'Do you want to change it?' },
  'mod.edit': { en: 'Edit' },
  'mod.postAnyway': { en: 'Post anyway' },
  'mod.nudgeSent': { en: 'That may have sounded hurtful.' },
  'mod.limited': { en: 'Hidden behind a warning for others' },
  'mod.limitedReader': { en: 'This may be hurtful.' },
  'mod.show': { en: 'Show' },
  'mod.hold': { en: 'We are checking this. It will appear if it follows our rules.' },
  'mod.underReview': { en: 'Under review' },
  'mod.block': { en: "This text can't be posted. You can change it and try again." },
  'mod.blockName': { en: "This name can't be used. Please choose another." },
  'mod.appeal': { en: 'Ask for a review' },
  'mod.appealNote': { en: 'Add a note (optional)' },
  'mod.appealSent': { en: 'Thank you. A person will take another look.' },
  'mod.appealOverturned': { en: 'We looked again and restored it.' },
  'mod.appealUpheld': { en: 'We looked again and our decision stays.' },
  'mod.supportTitle': { en: 'It sounds like things may be hard right now' },
  'mod.supportBody': { en: 'You are not alone. Talking to someone can help.' },
  'mod.supportCta': { en: 'See support options' },
  'mod.supportLater': { en: 'Not now' },
  'mod.report': { en: 'Report' },
  'mod.reportThanks': { en: 'Thank you. We will take a look.' },
  'mod.checking': { en: 'Checking…' },
  /* ---- Settings > Safety > Your recent decisions, and the appeal sheet ---- */
  'mod.decisionsTitle': { en: 'Your recent decisions' },
  'mod.decisionsSub': { en: 'See what was held or stopped, and ask for a review.' },
  'mod.decisionsIntro': { en: 'The last 30 days. We never show your text here.' },
  'mod.decisionsEmpty': { en: 'Nothing to show. Nothing you wrote was held, hidden or stopped in the last 30 days.' },
  'mod.decisionsFailed': { en: 'Could not load your decisions. Try again in a moment.' },
  'mod.retry': { en: 'Try again' },
  'mod.more': { en: 'Show more' },
  'mod.surfaceUsername': { en: 'Username' },
  'mod.surfaceName': { en: 'Name' },
  'mod.surfaceTag': { en: 'Tag' },
  'mod.surfaceBio': { en: 'Bio' },
  'mod.surfaceCaption': { en: 'Caption' },
  'mod.surfaceComment': { en: 'Comment' },
  'mod.surfaceReply': { en: 'Reply' },
  'mod.surfaceOther': { en: 'Text' },
  'mod.actionLimit': { en: 'Hidden behind a warning' },
  'mod.actionHold': { en: 'Held for a look' },
  'mod.actionBlock': { en: 'Not posted' },
  'mod.actionOther': { en: 'Checked' },
  'mod.statusOpen': { en: 'A person is taking a look.' },
  'mod.appealSend': { en: 'Send' },
  'mod.appealCount': { en: '{{used}} of {{max}}' },
  'mod.appealFailed': { en: 'We could not send that. Please try again.' },
  'mod.appealExists': { en: 'You already asked for a review of this one.' },
  'mod.appealGone': { en: "This one can't be reviewed." },
  'mod.appealCheck': { en: 'Check the answer' },
  'mod.showHidden': { en: 'Show the hidden text' },
  'mod.hiddenChat': { en: 'Message hidden behind a warning' },
  'mod.close': { en: 'Close' },
  'mod.guidelines': { en: 'How automatic checks work' },
  'mod.explainAppeal': { en: 'Every review is read by a person. Open your recent decisions to ask for a review of something we hid, held or did not post.' },
  'mod.explainAppealMail': { en: 'If something is missing from that list, send us the details and we will pick it up.' },
} as const satisfies Record<string, Row>

export type TextmodKey = keyof typeof TEXTMOD_STRINGS

export function textmodLang(language: string | null | undefined): TextmodLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function mt(lang: TextmodLang, key: TextmodKey, params?: Record<string, string | number>): string {
  const row = TEXTMOD_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** True for a key this table owns (used to read a server `messageKey`). */
export function isTextmodKey(key: unknown): key is TextmodKey {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(TEXTMOD_STRINGS, key)
}
