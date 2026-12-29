/* =========================================================
   Guest mode: every string a person without an account sees
   (docs/guest/BRIEF.md 4.3, 4.4, 4.5, 4.6 and the guest screens).

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need
   translation for now"). Arabic, Sorani and Kurmanji readers see
   the English line. The catalog gate counts these gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs), so a translator can
   add `ar` / `ckb` / `kmr` to a row later without touching a screen.

   The `gate.*` keys are the ones packages/guest-core names in
   GATED_ACTIONS (`copy: 'gate.like'`), word for word as in the brief.
   ========================================================= */
import { pluralCategory, type PluralCategory } from '../../../shared/i18n/plural.ts'

export type GuestLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }
type PluralRow = { en: Partial<Record<PluralCategory, string>> & { other: string } } & Partial<Record<Exclude<GuestLang, 'en'>, Partial<Record<PluralCategory, string>> & { other: string }>>

export const GUEST_STRINGS = {
  /* ---- the gate sheet (BRIEF 4.3 and 4.4) ---- */
  'gate.title.sub': { en: 'Join Nibras to like, follow, comment and message' },
  'gate.like': { en: 'Sign up to like this' },
  'gate.follow': { en: 'Sign up to follow' },
  'gate.save': { en: 'Sign up to save this' },
  'gate.comment': { en: 'Sign up to join the conversation' },
  'gate.share': { en: 'Sign up to send this to a friend' },
  'gate.message': { en: 'Sign up to send a message' },
  'gate.buy': { en: 'Sign up to buy' },
  'gate.story': { en: 'Sign up to watch stories' },
  'gate.create': { en: 'Sign up to share your own' },
  'gate.report': { en: 'Sign up to report this' },
  'gate.generic': { en: 'Sign up to continue' },
  'gate.nudge': { en: 'Like what you see? Create an account to get reels picked for you' },
  'gate.reportAlt': { en: 'Report without an account' },
  'gate.cta.signup': { en: 'Create account' },
  'gate.cta.login': { en: 'Log in' },
  'gate.cta.later': { en: 'Not now' },
  'gate.a11y.title': { en: 'Account needed' },

  /* ---- the guest settings sheet (language and theme only) ---- */
  'settings.open': { en: 'Language and appearance' },
  'settings.title': { en: 'Language and appearance' },
  'settings.language': { en: 'Language' },
  'settings.theme': { en: 'Appearance' },
  'settings.theme.system': { en: 'Same as device' },
  'settings.theme.light': { en: 'Light' },
  'settings.theme.dark': { en: 'Dark' },
  'settings.note': { en: 'These two settings stay on this device.' },

  /* ---- tabs and chrome ---- */
  'tab.reels': { en: 'Reels' },
  'tab.home': { en: 'Home' },
  'tab.explore': { en: 'Explore' },
  'tab.chats': { en: 'Chats' },
  'tab.me': { en: 'Me' },
  'tab.create': { en: 'Create' },

  /* ---- reels ---- */
  'reels.empty.title': { en: 'No reels to show yet' },
  'reels.empty.body': { en: 'New reels arrive all the time. Check again in a moment.' },
  'reels.camera': { en: 'Create a reel' },
  'reels.comments.title': { en: 'Comments' },
  'reels.comments.empty': { en: 'No comments yet.' },

  /* ---- home ---- */
  'home.title': { en: 'Popular on Nibras' },
  'home.empty.title': { en: 'Nothing to show yet' },
  'home.empty.body': { en: 'Popular posts will appear here.' },

  /* ---- explore ---- */
  'discover.search': { en: 'Search people and tags' },
  'discover.people': { en: 'Popular people' },
  'discover.tags': { en: 'Trending tags' },
  'discover.results.people': { en: 'People' },
  'discover.results.tags': { en: 'Tags' },
  'discover.results.none': { en: 'Nothing found for this search.' },
  'discover.results.short': { en: 'Type at least two characters to search.' },

  /* ---- post, profile, tag ---- */
  'post.title': { en: 'Post' },
  'post.comments': { en: 'Comments' },
  'post.comments.empty': { en: 'No comments yet.' },
  'post.composer': { en: 'Sign up to join the conversation' },
  'post.comment.reply': { en: 'Reply' },
  'profile.follow': { en: 'Follow' },
  'profile.message': { en: 'Message' },
  'profile.more': { en: 'More' },
  'profile.share': { en: 'Share' },
  'profile.posts.empty': { en: 'No posts to show.' },
  'profile.verified': { en: 'Verified' },
  'tag.follow': { en: 'Follow this tag' },
  'tag.title': { en: 'Tag' },
  'tag.empty': { en: 'No public posts with this tag yet.' },
  'share.title': { en: 'Share' },
  'share.copy': { en: 'Copy link' },
  'share.os': { en: 'Share with other apps' },
  'share.inApp': { en: 'Send to a friend in Nibras' },
  'share.copied': { en: 'Link copied' },
  'share.failed': { en: 'We could not make a link for this.' },
  'share.link': { en: 'Share link' },

  /* ---- information pages ---- */
  'help.title': { en: 'Help' },
  'help.about': { en: 'About Nibras' },
  'help.terms': { en: 'Terms of Service' },
  'help.privacy': { en: 'Privacy Policy' },
  'help.guidelines': { en: 'Community Guidelines' },
  'help.report.title': { en: 'Report content without an account' },
  'help.report.body': { en: 'You can report a post, a reel, a comment or a profile with the report form on our website. It opens in your browser and needs no account.' },
  'help.report.open': { en: 'Open the report form' },
  'help.report.openFailed': { en: 'We could not open the report form.' },
  'help.signin': { en: 'Sign in or create an account' },

  /* ---- not available, offline, limits ---- */
  'unavailable.title': { en: 'This content isn’t available' },
  'unavailable.body': { en: 'It may have been removed, or it may not be shared publicly.' },
  'unavailable.cta': { en: 'Watch reels' },
  'net.offline.title': { en: 'No connection' },
  'net.offline.body': { en: 'Check your internet connection and try again.' },
  'net.retry': { en: 'Retry' },
  'net.failed.title': { en: 'Something went wrong' },
  'net.failed.body': { en: 'We could not load this. Please try again.' },
  'net.wait': { en: 'Please wait {{seconds}} seconds' },
  'net.more': { en: 'Loading more' },
  'net.back': { en: 'Go back' },

  /* ---- after sign-up or log-in (BRIEF 4.6) ---- */
  'replay.like': { en: 'Liked' },
  'replay.comment_like': { en: 'Liked the comment' },
  'replay.follow': { en: 'Following' },
  'replay.save': { en: 'Saved' },
  'replay.undo': { en: 'Undo' },
  'replay.failed': { en: 'We could not finish that. You can try it again.' },
  'interests.useWatched': { en: 'Use what I watched' },
  'interests.useWatched.hint': { en: 'Picks up to 8 topics from the reels you watched on this device. Nothing is sent until you tap this.' },
} as const satisfies Record<string, Row>

export const GUEST_PLURALS = {
  'profile.followers': { en: { one: '{{count}} follower', other: '{{count}} followers' } },
  'profile.following': { en: { one: '{{count}} following', other: '{{count}} following' } },
  'profile.postCount': { en: { one: '{{count}} post', other: '{{count}} posts' } },
  'post.commentCount': { en: { one: '{{count}} comment', other: '{{count}} comments' } },
} as const satisfies Record<string, PluralRow>

export type GuestKey = keyof typeof GUEST_STRINGS
export type GuestCountKey = keyof typeof GUEST_PLURALS

export const hasGuestKey = (key: string): key is GuestKey => Object.prototype.hasOwnProperty.call(GUEST_STRINGS, key)

export function guestLang(language: string | null | undefined): GuestLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function gt(lang: GuestLang, key: GuestKey, params?: Record<string, string | number>): string {
  const row = GUEST_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** A counted line, with the CLDR form of `lang` (English forms when that language has none yet). */
export function gtCount(lang: GuestLang, key: GuestCountKey, count: number, params?: Record<string, string | number>): string {
  const row = GUEST_PLURALS[key] as PluralRow
  const own = lang === 'en' ? undefined : row[lang]
  const forms = own ?? row.en
  const useLang = own ? lang : 'en'
  const cat = pluralCategory(useLang, count)
  return fill(forms[cat] ?? forms.other, { count, ...params })
}
