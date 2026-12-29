/* =========================================================
   Create account, steps 7 to 11 (interests, photo, contacts,
   follow, notifications) and their two Settings screens:
   the strings.

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26). Same rules as
   lib/strings.ts: no sentence built from fragments, counted
   strings are plural rows, placeholders are {{name}}, and nothing
   here is ever a raw server code (lib/onboardingErrors.ts maps
   every code the server can answer to a sentence below).

   Topic labels live HERE, keyed by the server's topic id
   (GET /interests/topics returns only ids). A topic the app has
   no label for is not shown (a retired or future topic is never
   an error, BRIEF E24).
   ========================================================= */
import { pluralCategory, type PluralCategory } from '../../../shared/i18n/plural.ts'

export type OnbLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }
type PluralRow = { en: Partial<Record<PluralCategory, string>> & { other: string } } & Partial<Record<Exclude<OnbLang, 'en'>, Partial<Record<PluralCategory, string>> & { other: string }>>

export const ONBOARDING_STRINGS = {
  /* ---- shared buttons and states ---- */
  'onb.continue': { en: 'Continue' },
  'onb.notNow': { en: 'Not now' },
  'onb.skip': { en: 'Skip' },
  'onb.saving': { en: 'Saving…' },
  'onb.retry': { en: 'Try again' },
  'onb.loading': { en: 'Loading…' },
  'onb.openSettings': { en: 'Open Settings' },
  'onb.done': { en: 'Done' },
  'onb.cancel': { en: 'Cancel' },

  /* ---- errors (one sentence each; never a code) ---- */
  'onb.err.offline': { en: 'Couldn’t reach Nibras. Check your connection and try again.' },
  'onb.err.generic': { en: 'Something went wrong. Please try again.' },
  'onb.err.tooMany': { en: 'Too many tries. Please wait a moment and try again.' },
  'onb.err.signedOut': { en: 'Please sign in again to continue.' },
  'onb.err.interests.unknown_topic': { en: 'One of those topics isn’t available any more. Please pick again.' },
  'onb.err.interests.conflict': { en: 'A topic can’t be in both lists. Please check your choices.' },
  'onb.err.interests.too_few': { en: 'Pick at least 3 topics.' },
  'onb.err.interests.too_many': { en: 'Pick no more than 10 topics.' },
  'onb.err.interests.too_many_less': { en: 'Choose no more than 10 topics to see less of.' },
  'onb.err.interests.generic': { en: 'Please check the topics you picked and try again.' },
  'onb.err.contacts.minor': { en: 'Finding people by phone number isn’t available for your account.' },
  'onb.err.contacts.invalid': { en: 'Please choose who can find you by your number.' },
  'onb.err.contacts.budget': { en: 'You’ve checked a lot of numbers today. Please try again tomorrow.' },
  'onb.err.contacts.flagged': { en: 'We can’t check contacts right now. Please try again later.' },
  'onb.err.step': { en: 'We couldn’t save where you are in setup. You can carry on.' },

  /* ---- step 7: interests ---- */
  'onb.interests.title': { en: 'What do you want to see?' },
  'onb.interests.subtitle': { en: 'Pick 3 to 10 topics. You can change this any time in Settings.' },
  'onb.interests.groupLabel': { en: 'Topics' },
  'onb.interests.lessTitle': { en: 'Anything you’d like to see less of?' },
  'onb.interests.lessHint': { en: 'Optional. These topics will show up less in your feed.' },
  'onb.interests.lessGroupLabel': { en: 'Topics to see less of' },
  'onb.interests.skipPopular': { en: 'Skip: show me popular posts' },
  'onb.interests.skipAll': { en: 'Skip the rest of setup' },
  'onb.interests.loadErr': { en: 'Couldn’t load the topics.' },
  'onb.interests.selectedA11y': { en: '{{label}}, selected' },
  'onb.interests.lessSelectedA11y': { en: '{{label}}, see less, selected' },

  /* ---- step 8: photo ---- */
  'onb.avatar.title': { en: 'Add a photo' },
  'onb.avatar.subtitle': { en: 'Help people recognise you. You can change it any time.' },
  'onb.avatar.change': { en: 'Change profile photo' },
  'onb.avatar.choose': { en: 'Choose a photo' },
  'onb.avatar.sheetTitle': { en: 'Profile photo' },
  'onb.avatar.take': { en: 'Take photo' },
  'onb.avatar.library': { en: 'Choose from library' },
  'onb.avatar.remove': { en: 'Remove photo' },
  'onb.avatar.permission': { en: 'Nibras does not have permission to use your photos or camera. Grant it in Settings and try again.' },

  /* ---- step 9: contacts ---- */
  'onb.contacts.title': { en: 'Find people you know' },
  'onb.contacts.subtitle': { en: 'See which of your contacts are already on Nibras.' },
  'onb.contacts.line.numbers': { en: 'We compare phone numbers only. Names, emails and photos stay on your phone.' },
  'onb.contacts.line.coded': { en: 'Numbers are sent over an encrypted connection and kept only as one-way codes, never as numbers.' },
  'onb.contacts.line.delete': { en: 'You can delete everything with one tap in Settings.' },
  'onb.contacts.notify': { en: 'Tell me when people I know join' },
  'onb.contacts.notifyHint': { en: 'Off by default. Turning it on keeps one-way codes of your contacts’ numbers so we can tell you.' },
  'onb.contacts.discover.title': { en: 'Who can find me by my number' },
  'onb.contacts.discover.everyone': { en: 'Everyone' },
  'onb.contacts.discover.everyoneHint': { en: 'Anyone who has my number saved' },
  'onb.contacts.discover.mutual': { en: 'People I also know' },
  'onb.contacts.discover.mutualHint': { en: 'Only people whose number I have saved too' },
  'onb.contacts.discover.nobody': { en: 'Nobody' },
  'onb.contacts.discover.nobodyHint': { en: 'Nobody finds me by my number' },
  'onb.contacts.reading': { en: 'Reading phone numbers…' },
  'onb.contacts.cancel': { en: 'Cancel' },
  'onb.contacts.cancelled': { en: 'Stopped. Anyone found so far is shown below.' },
  'onb.contacts.noNumbers': { en: 'We didn’t find any mobile numbers to check.' },
  'onb.contacts.none': { en: 'No matches yet.' },
  'onb.contacts.noneNotify': { en: 'No matches yet. We’ll tell you when people you know join.' },
  'onb.contacts.limited': { en: 'You shared some of your contacts with Nibras.' },
  'onb.contacts.chooseMore': { en: 'Choose more contacts' },
  'onb.contacts.pick': { en: 'Choose a contact' },
  'onb.contacts.pickAnother': { en: 'Choose another contact' },
  'onb.contacts.pickHint': { en: 'Pick the people you want to look for. Nibras only sees their phone numbers.' },
  'onb.contacts.useAll': { en: 'Use all my contacts instead' },
  'onb.contacts.useAllTitle': { en: 'Let Nibras read your phone numbers?' },
  'onb.contacts.useAllMessage': { en: 'Android will ask for permission to read your contacts. Nibras reads phone numbers only, not names, emails or photos.' },
  'onb.contacts.useAllConfirm': { en: 'Continue' },
  'onb.contacts.denied': { en: 'Contacts access is off. You can turn it on in Settings, or skip this step.' },
  'onb.contacts.unavailable': { en: 'Finding people from your contacts isn’t available on this device.' },
  'onb.contacts.minorSkipped': { en: 'Finding people by phone number isn’t available for your account.' },
  'onb.contacts.disconnect': { en: 'Disconnect and delete' },
  'onb.contacts.disconnectTitle': { en: 'Disconnect and delete?' },
  'onb.contacts.disconnectMessage': { en: 'This deletes every stored code of your contacts’ numbers and turns these features off. People who follow you aren’t affected.' },
  'onb.contacts.stop.daily_cap': { en: 'You’ve reached today’s limit. You can try again tomorrow.' },
  'onb.contacts.stop.request_cap': { en: 'That was more than we can check at once. You can try again later.' },
  'onb.contacts.stop.flagged': { en: 'We can’t check contacts right now. Please try again later.' },
  'onb.contacts.stop.minor': { en: 'Finding people by phone number isn’t available for your account.' },
  'onb.contacts.stop.budget': { en: 'You’ve checked a lot of numbers today. You can try again tomorrow.' },
  'onb.contacts.stop.offline': { en: 'The connection dropped. Anyone found so far is shown below. You can try again.' },
  'onb.contacts.stop.error': { en: 'Something went wrong part of the way. Anyone found so far is shown below.' },
  'onb.contacts.peopleLabel': { en: 'People you know on Nibras' },

  /* ---- step 10: follow ---- */
  'onb.follow.title': { en: 'Follow accounts to start' },
  'onb.follow.subtitle': { en: 'Follow 5 to get your feed going. You don’t have to.' },
  'onb.follow.empty': { en: 'Nothing to suggest yet. You can find people any time in Search.' },
  'onb.follow.loadErr': { en: 'Couldn’t load suggestions.' },
  'onb.follow.follow': { en: 'Follow' },
  'onb.follow.following': { en: 'Following' },
  'onb.follow.requested': { en: 'Requested' },
  'onb.follow.err': { en: 'Couldn’t follow right now. Please try again.' },
  'onb.follow.a11y': { en: '{{name}}, @{{username}}. {{reason}}' },

  /* ---- step 11: notifications ---- */
  'onb.notif.title': { en: 'Stay in the loop' },
  'onb.notif.subtitle': { en: 'Nibras can let you know when something needs you.' },
  'onb.notif.l1': { en: 'Replies and mentions' },
  'onb.notif.l2': { en: 'New messages' },
  'onb.notif.l3': { en: 'New followers' },
  'onb.notif.turnOn': { en: 'Turn on notifications' },
  'onb.notif.finish': { en: 'Start using Nibras' },
  'onb.notif.on': { en: 'Notifications are on.' },
  'onb.notif.allowedNoDelivery': { en: 'Notifications are allowed, but this phone can’t receive them from Nibras yet.' },
  'onb.notif.unsupported': { en: 'Notifications aren’t available on this device.' },
  'onb.notif.denied': { en: 'Notifications are off for Nibras. You can turn them on in Settings.' },

  /* ---- Settings: What I want to see ---- */
  'onb.settings.interests.title': { en: 'What I want to see' },
  'onb.settings.interests.row': { en: 'What I want to see' },
  'onb.settings.interests.rowSubtitle': { en: 'Topics for your feed' },
  'onb.settings.interests.help': { en: 'Pick 3 to 10 topics. Nibras uses them to choose posts for you, and never shows them to anyone else.' },
  'onb.settings.interests.save': { en: 'Save' },
  'onb.settings.interests.clear': { en: 'Clear my choices' },
  'onb.settings.interests.saved': { en: 'Saved' },
  'onb.settings.interests.cleared': { en: 'Cleared. Your feed will start from popular posts.' },
  'onb.settings.interests.clearTitle': { en: 'Clear your choices?' },
  'onb.settings.interests.clearMessage': { en: 'Your feed will go back to popular posts until you pick topics again.' },
  'onb.settings.interests.clearConfirm': { en: 'Clear' },

  /* ---- Settings: Contacts ---- */
  'onb.settings.contacts.title': { en: 'Contacts' },
  'onb.settings.contacts.row': { en: 'Contacts' },
  'onb.settings.contacts.rowSubtitle': { en: 'Find people you know, and who can find you' },
  'onb.settings.contacts.statusLabel': { en: 'Status' },
  'onb.settings.contacts.on': { en: 'On' },
  'onb.settings.contacts.off': { en: 'Off' },
  'onb.settings.contacts.lastChecked': { en: 'Last checked {{date}}' },
  'onb.settings.contacts.neverChecked': { en: 'Not checked yet' },
  'onb.settings.contacts.rerun': { en: 'Find people I know' },
  'onb.settings.contacts.rerunAgain': { en: 'Find people I know again' },
  'onb.settings.contacts.switches': { en: 'Your choices' },
  'onb.settings.contacts.saveErr': { en: 'Couldn’t change that setting.' },
} as const satisfies Record<string, Row>

export const ONBOARDING_PLURALS = {
  'onb.interests.chosen': { en: { one: '{{count}} topic chosen', other: '{{count}} topics chosen' } },
  'onb.interests.needMore': { en: { one: 'Pick {{count}} more to continue', other: 'Pick {{count}} more to continue' } },
  'onb.interests.lessChosen': { en: { one: '{{count}} topic to see less of', other: '{{count}} topics to see less of' } },
  'onb.contacts.checking': { en: { one: 'Checking {{count}} number…', other: 'Checking {{count}} numbers…' } },
  'onb.contacts.found': { en: { one: '{{count}} person you know is on Nibras', other: '{{count}} people you know are on Nibras' } },
  'onb.contacts.removed': { en: { one: '{{count}} number removed', other: '{{count}} numbers removed' } },
  'onb.follow.followed': { en: { one: '{{count}} followed', other: '{{count}} followed' } },
  'onb.follow.continueWith': { en: { one: 'Continue with {{count}} follow', other: 'Continue with {{count}} follows' } },
} as const satisfies Record<string, PluralRow>

/** The 24 starter topics, in the server's order. Labels are English for now; `icon` is a name from the app's Icon set. */
export const TOPICS = {
  music: { en: 'Music', icon: 'music' },
  movies_series: { en: 'Movies and series', icon: 'video' },
  comedy: { en: 'Comedy', icon: 'emoji' },
  gaming: { en: 'Gaming', icon: 'bolt' },
  anime_comics: { en: 'Anime and comics', icon: 'sparkle' },
  football: { en: 'Football', icon: 'trending' },
  sports_other: { en: 'Other sports', icon: 'stats' },
  fitness: { en: 'Fitness', icon: 'heart' },
  technology: { en: 'Technology', icon: 'robot' },
  science: { en: 'Science', icon: 'sparkle' },
  education: { en: 'Education', icon: 'library' },
  books_poetry: { en: 'Books and poetry', icon: 'book' },
  history: { en: 'History', icon: 'history' },
  business_money: { en: 'Business and money', icon: 'stats' },
  art_design: { en: 'Art and design', icon: 'palette' },
  photography: { en: 'Photography', icon: 'camera' },
  fashion_beauty: { en: 'Fashion and beauty', icon: 'star' },
  diy_crafts: { en: 'DIY and crafts', icon: 'edit' },
  food_cooking: { en: 'Food and cooking', icon: 'gift' },
  travel: { en: 'Travel', icon: 'location' },
  nature_outdoors: { en: 'Nature and outdoors', icon: 'sun' },
  pets_animals: { en: 'Pets and animals', icon: 'heart' },
  cars: { en: 'Cars', icon: 'devices' },
  home_garden: { en: 'Home and garden', icon: 'home' },
} as const satisfies Record<string, { en: string; ar?: string; ckb?: string; kmr?: string; icon: string }>

export type TopicId = keyof typeof TOPICS
export const TOPIC_IDS = Object.keys(TOPICS) as TopicId[]
/** The labels as catalog rows (`onb.topic.<id>`), so the i18n gate counts them like every other string. */
export const TOPIC_LABELS: Record<string, { en: string }> = Object.fromEntries(TOPIC_IDS.map(id => [`onb.topic.${id}`, { en: TOPICS[id].en }]))
export const isTopicId = (id: string): id is TopicId => Object.prototype.hasOwnProperty.call(TOPICS, id)

export type OnbKey = keyof typeof ONBOARDING_STRINGS
export type OnbCountKey = keyof typeof ONBOARDING_PLURALS
export const hasOnbKey = (key: string): key is OnbKey => Object.prototype.hasOwnProperty.call(ONBOARDING_STRINGS, key)

export function onbLang(language: string | null | undefined): OnbLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function ot(lang: OnbLang, key: OnbKey, params?: Record<string, string | number>): string {
  const row = ONBOARDING_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** A counted line, with the CLDR form of `lang` (English forms when that language has none yet). */
export function otCount(lang: OnbLang, key: OnbCountKey, count: number, params?: Record<string, string | number>): string {
  const row = ONBOARDING_PLURALS[key] as PluralRow
  const own = lang === 'en' ? undefined : row[lang]
  const forms = own ?? row.en
  const useLang = own ? lang : 'en'
  const cat = pluralCategory(useLang, count)
  return fill(forms[cat] ?? forms.other, { count, ...params })
}

/** A topic's label, or null when the app has none (the topic is then not shown). */
export function topicLabel(lang: OnbLang, id: string): string | null {
  if (!isTopicId(id)) return null
  const row = TOPICS[id] as { en: string; ar?: string; ckb?: string; kmr?: string }
  return row[lang] ?? row.en
}
