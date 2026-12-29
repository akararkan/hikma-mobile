/* =========================================================
   Create account: the screens' strings (steps 1 to 6).

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need
   translation for now"). Arabic, Sorani and Kurmanji readers see
   the English line. The catalog gate counts these gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs), so a translator can
   add `ar` / `ckb` / `kmr` to a row later without touching a screen.

   Rules kept so translation stays possible:
     - no sentence is built from fragments;
     - counted strings are plural rows (CLDR forms per language);
     - placeholders are {{name}} and stay as they are;
     - NOTHING here is ever a raw server code: every code the
       server or signup-core can answer has a friendly sentence
       (lib/errors.ts maps them; lib/__tests__ proves none is missing).
   ========================================================= */
import { pluralCategory, type PluralCategory } from '../../../shared/i18n/plural.ts'

export type SignupLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }
type PluralRow = { en: Partial<Record<PluralCategory, string>> & { other: string } } & Partial<Record<Exclude<SignupLang, 'en'>, Partial<Record<PluralCategory, string>> & { other: string }>>

export const SIGNUP_STRINGS = {
  /* ---- chrome: progress, leaving, shared buttons ---- */
  'signup.progress': { en: 'Step {{n}} of {{total}}' },
  'signup.progress.a11y': { en: 'Create account, step {{n}} of {{total}}' },
  'signup.back': { en: 'Back' },
  'signup.cancel': { en: 'Cancel sign-up' },
  'signup.leave.title': { en: 'Leave sign-up?' },
  'signup.leave.message': { en: 'Nothing is saved to an account yet. If you come back soon, you can carry on where you stopped.' },
  'signup.leave.confirm': { en: 'Leave' },
  'signup.leave.stay': { en: 'Keep going' },
  'signup.change.title': { en: 'Use a different number?' },
  'signup.change.message': { en: 'This ends the sign-up you started with this number. We’ll send a new code to the new one.' },
  'signup.change.confirm': { en: 'Change number' },
  'signup.change.stay': { en: 'Keep this number' },
  'signup.continue': { en: 'Continue' },
  'signup.retry': { en: 'Try again' },
  'signup.checking': { en: 'Checking…' },
  'signup.signIn': { en: 'Sign in' },
  'signup.close': { en: 'Close' },

  /* ---- errors that belong to no single field ---- */
  'signup.err.offline': { en: 'Couldn’t reach Nibras. Check your connection and try again.' },
  'signup.err.generic': { en: 'Something went wrong. Please try again.' },
  'signup.err.expired': { en: 'Your sign-up timed out. Please start again with your phone number.' },
  'signup.err.stepOrder': { en: 'Let’s pick up where you left off.' },
  'signup.err.phoneTaken': { en: 'This number already has a Nibras account. Sign in with your password instead.' },
  'signup.err.blocked': { en: 'You can’t create an account yet.' },

  /* ---- too many tries (every `why` the server can give) ---- */
  'signup.limit.country': { en: 'Nibras can’t send codes to numbers from this country yet.' },
  'signup.limit.locked': { en: 'Too many tries. This number is paused for a while.' },
  'signup.limit.too_soon': { en: 'Please wait a moment before asking for another code.' },
  'signup.limit.number_hour': { en: 'Too many codes have been sent to this number. Please try again later.' },
  'signup.limit.number_day': { en: 'Too many codes have been sent to this number today. Please try again tomorrow.' },
  'signup.limit.ip': { en: 'We can’t send a code right now. Please try again later.' },
  'signup.limit.device': { en: 'We can’t send a code right now. Please try again later.' },
  'signup.limit.country_budget': { en: 'We can’t send a code right now. Please try again later.' },
  'signup.limit.default': { en: 'Too many tries. Please wait a little and try again.' },
  'signup.limit.retryIn': { en: 'You can try again in {{time}}.' },

  /* ---- 1. phone ---- */
  'signup.phone.title': { en: 'Your phone number' },
  'signup.phone.subtitle': { en: 'We’ll text you a code to check that it’s yours.' },
  'signup.phone.country': { en: 'Country' },
  'signup.phone.countryA11y': { en: 'Country: {{name}}, calling code plus {{dial}}. Double tap to change.' },
  'signup.phone.countryTitle': { en: 'Choose a country' },
  'signup.phone.countrySearch': { en: 'Search countries' },
  'signup.phone.countryNone': { en: 'No country matches that.' },
  'signup.phone.field': { en: 'Phone number' },
  'signup.phone.placeholder': { en: '750 123 4567' },
  'signup.phone.cleaned': { en: 'We’ll send the code to {{number}}' },
  'signup.phone.note': { en: 'People who have your number can find you on Nibras. Change this any time in Settings' },
  'signup.phone.send': { en: 'Send code' },
  'signup.phone.sending': { en: 'Sending…' },
  'signup.phone.haveAccount': { en: 'Already have an account?' },
  'signup.phone.err.empty': { en: 'Enter your phone number.' },
  'signup.phone.err.invalid': { en: 'That doesn’t look like a phone number. Check the digits and the country.' },
  'signup.phone.err.not_mobile': { en: 'Please enter a mobile number.' },
  'signup.phone.err.country': { en: 'Nibras isn’t available for numbers from this country yet.' },
  'signup.phone.resuming': { en: 'Checking your earlier sign-up…' },
  'signup.phone.resumeOffline': { en: 'We couldn’t check your earlier sign-up. Check your connection and try again.' },
  'signup.phone.startOver': { en: 'Start over' },
  'signup.phone.expired': { en: 'Your earlier sign-up timed out. Start again with your phone number.' },

  /* ---- 2. code ---- */
  'signup.code.title': { en: 'Enter the code' },
  'signup.code.subtitle': { en: 'We sent a 6-digit code to {{number}}.' },
  'signup.code.checking': { en: 'Checking the code…' },
  'signup.code.resend': { en: 'Send a new code' },
  'signup.code.resendIn': { en: 'You can ask for a new code in {{time}}' },
  'signup.code.resending': { en: 'Sending a new code…' },
  'signup.code.resent': { en: 'We sent a new code.' },
  'signup.code.wrongNumber': { en: 'Wrong number?' },
  'signup.code.change': { en: 'Change number' },
  'signup.code.noCode': { en: 'Still no code? Check that the number is right and that you have signal. Codes can take a minute to arrive.' },
  'signup.code.err.invalid': { en: 'That code isn’t right. Check it and try again.' },
  'signup.code.exists.title': { en: 'You already have an account' },
  'signup.code.exists.body': { en: 'This number is already on Nibras. Sign in with your password.' },

  'signup.dev.code': { en: 'Development build: the test server sent the code {{code}}.' },
  'signup.dev.fill': { en: 'Fill it in' },

  /* ---- 3. name ---- */
  'signup.name.title': { en: 'What’s your name?' },
  'signup.name.subtitle': { en: 'This is the name people will see on your profile.' },
  'signup.name.first': { en: 'First name' },
  'signup.name.last': { en: 'Last name (optional)' },
  'signup.name.firstPlaceholder': { en: 'Aso' },
  'signup.name.lastPlaceholder': { en: 'Karim' },
  'signup.name.previewLabel': { en: 'Others will see' },
  'signup.name.previewEmpty': { en: 'Your name' },
  'signup.name.err.empty': { en: 'Enter your first name.' },
  'signup.name.err.too_long': { en: 'Keep it to 40 letters or fewer.' },
  'signup.name.err.bad_char': { en: 'Use letters only. Numbers, emoji and symbols aren’t allowed.' },
  'signup.name.err.no_letter': { en: 'Include at least one letter.' },
  'signup.name.err.bad_punctuation': { en: 'Apostrophes and hyphens can only go between letters, and no more than two.' },
  'signup.name.err.repeated': { en: 'That has the same letter too many times in a row.' },
  'signup.name.err.mixed_script': { en: 'Write each word in one alphabet. Don’t mix Latin and Arabic-script letters.' },
  'signup.name.err.blocked_word': { en: 'That name can’t be used.' },
  'signup.name.err.generic': { en: 'Check this name and try again.' },

  /* ---- 4. birthday ---- */
  'signup.birthday.title': { en: 'When were you born?' },
  'signup.birthday.why': { en: 'We ask so Nibras can keep younger people safe. Your birthday isn’t shown on your profile.' },
  'signup.birthday.day': { en: 'Day' },
  'signup.birthday.month': { en: 'Month' },
  'signup.birthday.year': { en: 'Year' },
  'signup.birthday.dayPlaceholder': { en: 'DD' },
  'signup.birthday.monthPlaceholder': { en: 'MM' },
  'signup.birthday.yearPlaceholder': { en: 'YYYY' },
  'signup.birthday.group': { en: 'Date of birth' },
  'signup.birthday.err.incomplete': { en: 'Enter the day, the month and the year.' },
  'signup.birthday.err.invalid_date': { en: 'That date doesn’t exist. Check the day, month and year.' },
  'signup.birthday.err.future': { en: 'That date is in the future.' },
  'signup.birthday.err.too_old': { en: 'That year is too far back. Check it and try again.' },
  'signup.birthday.err.too_young': { en: 'Check the date and try again.' },
  'signup.birthday.minorNote': { en: 'Because you’re under 18, people can’t find you by your phone number, and some features are limited to keep you safe.' },
  'signup.blocked.title': { en: 'You can’t create an account yet.' },
  'signup.blocked.body': { en: 'We can’t set up an account for you right now.' },

  /* ---- 5. username ---- */
  'signup.username.title': { en: 'Choose a username' },
  'signup.username.subtitle': { en: 'People can find you with it. You can change it later.' },
  'signup.username.field': { en: 'Username' },
  'signup.username.placeholder': { en: 'aso.karim' },
  'signup.username.hint': { en: 'Letters a to z, numbers, dots and underscores. 3 to 30 characters. Capital letters are saved as lowercase.' },
  'signup.username.checking': { en: 'Checking if it’s free…' },
  'signup.username.available': { en: '{{name}} is available.' },
  'signup.username.hold': { en: 'We’ll hold it for you for 10 minutes while you finish.' },
  'signup.username.unavailable': { en: 'That username isn’t available.' },
  'signup.username.suggestions': { en: 'Free right now' },
  'signup.username.suggestionA11y': { en: 'Use {{name}}' },
  'signup.username.rateLimited': { en: 'Slow down a little, then keep typing.' },
  'signup.username.taken': { en: 'Someone just took that username. Choose another.' },
  'signup.username.err.too_short': { en: 'Use at least 3 characters.' },
  'signup.username.err.too_long': { en: 'Use 30 characters or fewer.' },
  'signup.username.err.bad_char': { en: 'Use only the letters a to z, numbers, dots and underscores.' },
  'signup.username.err.bad_edge': { en: 'A username can’t start or end with a dot or an underscore.' },
  'signup.username.err.double_dot': { en: 'Two dots in a row aren’t allowed.' },
  'signup.username.err.all_digits': { en: 'Add some letters. A username can’t be only numbers.' },
  'signup.username.err.too_many_digits': { en: 'Use six numbers at most.' },
  'signup.username.err.reserved': { en: 'That username isn’t available.' },
  'signup.username.err.generic': { en: 'Check this username and try again.' },

  /* ---- 6. password ---- */
  'signup.password.title': { en: 'Create a password' },
  'signup.password.subtitle': { en: 'At least 8 characters. A longer phrase is stronger and easier to remember.' },
  'signup.password.field': { en: 'Password' },
  'signup.password.show': { en: 'Show password' },
  'signup.password.hide': { en: 'Hide password' },
  'signup.password.rule.length': { en: 'At least 8 characters' },
  'signup.password.rule.identity': { en: 'Doesn’t contain your name, username or number' },
  'signup.password.rule.met': { en: 'done' },
  'signup.password.rule.open': { en: 'not yet' },
  'signup.password.strength.none': { en: 'Password strength: not started' },
  'signup.password.strength.short': { en: 'Password strength: too short' },
  'signup.password.strength.okay': { en: 'Password strength: okay' },
  'signup.password.strength.strong': { en: 'Password strength: strong' },
  'signup.password.terms': { en: 'By continuing you accept the Terms and Privacy Policy.' },
  'signup.password.usernameLabel': { en: 'Your username' },
  'signup.password.change': { en: 'Change' },
  'signup.password.create': { en: 'Create account' },
  'signup.password.creating': { en: 'Creating your account…' },
  'signup.password.err.too_short': { en: 'Use at least 8 characters.' },
  'signup.password.err.too_long': { en: 'Use 128 characters or fewer.' },
  'signup.password.err.common': { en: 'That password is too common. Choose something harder to guess.' },
  'signup.password.err.repeated': { en: 'Don’t use the same character over and over.' },
  'signup.password.err.contains_identity': { en: 'Don’t put your name, username or phone number in your password.' },
  'signup.password.err.generic': { en: 'Choose a different password and try again.' },
} as const satisfies Record<string, Row>

export const SIGNUP_PLURALS = {
  'signup.wait.seconds': { en: { one: '{{count}} second', other: '{{count}} seconds' } },
  'signup.wait.minutes': { en: { one: '{{count}} minute', other: '{{count}} minutes' } },
  'signup.wait.hours': { en: { one: '{{count}} hour', other: '{{count}} hours' } },
  'signup.code.err.attemptsLeft': { en: { one: 'That code isn’t right. You have {{count}} try left.', other: 'That code isn’t right. You have {{count}} tries left.' } },
} as const satisfies Record<string, PluralRow>

export type SignupKey = keyof typeof SIGNUP_STRINGS
export type SignupCountKey = keyof typeof SIGNUP_PLURALS

export const hasSignupKey = (key: string): key is SignupKey => Object.prototype.hasOwnProperty.call(SIGNUP_STRINGS, key)
export const hasSignupCountKey = (key: string): key is SignupCountKey => Object.prototype.hasOwnProperty.call(SIGNUP_PLURALS, key)

export function signupLang(language: string | null | undefined): SignupLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function st(lang: SignupLang, key: SignupKey, params?: Record<string, string | number>): string {
  const row = SIGNUP_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** A counted line, with the CLDR form of `lang` (English forms when that language has none yet). */
export function stCount(lang: SignupLang, key: SignupCountKey, count: number, params?: Record<string, string | number>): string {
  const row = SIGNUP_PLURALS[key] as PluralRow
  const own = lang === 'en' ? undefined : row[lang]
  const forms = own ?? row.en
  const useLang = own ? lang : 'en'
  const cat = pluralCategory(useLang, count)
  return fill(forms[cat] ?? forms.other, { count, ...params })
}
