/* =========================================================
   Your activity: the page's strings.

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need
   translation for now"). Arabic, Sorani and Kurmanji readers see
   the English line. The catalog gate counts these gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs), so a translator can
   add `ar` / `ckb` / `kmr` to a row later without touching a screen.

   Rules kept so translation stays possible:
     - no sentence is built from fragments; a row's meaning comes
       from layout and icons (brief §7.1);
     - counted strings are plural rows (CLDR forms per language);
     - placeholders are {{name}} and stay as they are.
   ========================================================= */
import { pluralCategory, type PluralCategory } from '../../../shared/i18n/plural.ts'

export type ActivityLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }
type PluralRow = { en: Partial<Record<PluralCategory, string>> & { other: string } } & Partial<Record<Exclude<ActivityLang, 'en'>, Partial<Record<PluralCategory, string>> & { other: string }>>

export const ACTIVITY_STRINGS = {
  'activity.title': { en: 'Your activity' },
  'activity.privacyNote': { en: 'Only you can see this' },
  'activity.privacyTitle': { en: 'Who can see your activity' },
  'activity.privacyBody': { en: 'Nobody else. This page and everything on it is private to you. Removing something here takes it out of your history. Removing a like also removes the like from the post, and deleting a comment deletes it for everyone.' },
  'activity.privacyFeed': { en: 'Your feed may still remember a removed view for a while.' },

  'activity.group.watched': { en: 'Watched' },
  'activity.group.interactions': { en: 'Interactions' },
  'activity.group.searches': { en: 'Searches' },
  'activity.group.manage': { en: 'Manage' },

  'activity.cat.reels': { en: 'Reels and videos' },
  'activity.cat.posts': { en: 'Posts' },
  'activity.cat.likes': { en: 'Likes' },
  'activity.cat.comments': { en: 'Comments' },
  'activity.cat.saves': { en: 'Saved' },
  'activity.cat.searches': { en: 'Search history' },

  'activity.pause': { en: 'Pause history' },
  'activity.pauseHint': { en: 'New views and searches won’t be saved' },
  'activity.pausedBanner': { en: 'History is paused. New activity isn’t being saved.' },
  'activity.turnOn': { en: 'Turn on' },
  'activity.autoDelete': { en: 'Auto-delete' },
  'activity.autoDeleteRule': { en: 'Watch and search history older than this is removed automatically. Likes, comments and saves are never touched.' },
  'activity.autoDelete.off': { en: 'Off' },
  'activity.autoDelete.30': { en: '30 days' },
  'activity.autoDelete.90': { en: '90 days' },
  'activity.autoDelete.180': { en: '180 days' },
  'activity.autoDelete.365': { en: '1 year' },
  'activity.export': { en: 'Download your data' },
  'activity.exportHint': { en: 'A copy of your account, posts and history' },
  'activity.fullLog': { en: 'Full log' },
  'activity.fullLogHint': { en: 'Everything, including Q&A, papers and follows' },
  'activity.settingsFailed': { en: 'Couldn’t save that setting. Try again.' },

  'activity.section.today': { en: 'Today' },
  'activity.section.yesterday': { en: 'Yesterday' },
  'activity.section.thisWeek': { en: 'This week' },
  'activity.section.thisMonth': { en: 'This month' },
  'activity.section.unknown': { en: 'Earlier' },

  'activity.unavailable': { en: 'This content is no longer available' },
  'activity.unavailableParent': { en: 'Post no longer available' },
  'activity.emptyTitle': { en: 'Nothing here yet' },
  'activity.empty.reels': { en: 'Reels you watch show up here, newest first.' },
  'activity.empty.posts': { en: 'Posts you open show up here, newest first.' },
  'activity.empty.likes': { en: 'Posts and reels you like show up here.' },
  'activity.empty.comments': { en: 'Comments you write show up here.' },
  'activity.empty.searches': { en: 'What you search for shows up here.' },
  'activity.emptyAction.reels': { en: 'Watch reels' },
  'activity.emptyAction.posts': { en: 'Go to Home' },
  'activity.emptyAction.likes': { en: 'Go to Home' },
  'activity.emptyAction.comments': { en: 'Go to Home' },
  'activity.emptyAction.searches': { en: 'Search' },
  'activity.filtersEmpty': { en: 'No results for these filters' },
  'activity.clearFilters': { en: 'Clear filters' },
  'activity.errorTitle': { en: 'Couldn’t load your activity' },
  'activity.errorBusy': { en: 'Too many requests. Try again in a moment.' },
  'activity.retry': { en: 'Try again' },
  'activity.loadMoreFailed': { en: 'Couldn’t load more' },
  'activity.offline': { en: 'You’re offline. Showing saved activity.' },
  'activity.offlineRemove': { en: 'You’re offline. Removing needs a connection, so you can trust it really happened.' },
  'activity.end': { en: 'That’s everything' },
  'activity.undo': { en: 'Undo' },
  'activity.removeFailed': { en: 'Couldn’t remove it, so it’s back in the list.' },

  'activity.menu.open': { en: 'Open' },
  'activity.menu.remove': { en: 'Remove from history' },
  'activity.menu.removeLike': { en: 'Remove like' },
  'activity.menu.deleteComment': { en: 'Delete comment' },
  'activity.menu.searchAgain': { en: 'Search again' },
  'activity.moreFor': { en: 'More options for {{name}}' },
  'activity.removeSearch': { en: 'Remove {{term}}' },
  'activity.deleteCommentTitle': { en: 'Delete this comment?' },
  'activity.deleteCommentBody': { en: 'It’s removed from the post for everyone. This can’t be undone.' },
  'activity.delete': { en: 'Delete' },
  'activity.commentDeleted': { en: 'Comment deleted' },

  'activity.type.all': { en: 'All' },
  'activity.type.post': { en: 'Posts' },
  'activity.type.reel': { en: 'Reels' },
  'activity.type.text': { en: 'Words' },
  'activity.type.hashtag': { en: 'Hashtags' },
  'activity.date.any': { en: 'Any time' },
  'activity.date.today': { en: 'Today' },
  'activity.date.week': { en: 'Last 7 days' },
  'activity.date.month': { en: 'Last 30 days' },
  'activity.date.title': { en: 'Show activity from' },
  'activity.sort.desc': { en: 'Newest first' },
  'activity.sort.asc': { en: 'Oldest first' },
  'activity.sort.relevant': { en: 'Most engaged' },
  'activity.filter.type': { en: 'Show' },
  'activity.view.grid': { en: 'Show as grid' },
  'activity.view.list': { en: 'Show as list' },

  'activity.a11y.reel': { en: 'Reel by {{author}}, {{time}}' },
  'activity.a11y.post': { en: 'Post by {{author}}, {{time}}' },
  'activity.a11y.like': { en: 'Liked post by {{author}}, {{time}}' },
  'activity.a11y.comment': { en: 'Your comment: {{text}}, {{time}}' },
  'activity.a11y.search': { en: 'Search: {{term}}, {{time}}' },
  'activity.a11y.unavailable': { en: 'Content no longer available, {{time}}' },
  'activity.a11y.progress': { en: '{{percent}} percent watched' },
} as const satisfies Record<string, Row>

export const ACTIVITY_PLURALS = {
  'activity.removed': { en: { one: '{{count}} removed', other: '{{count}} removed' } },
  'activity.items': { en: { one: '{{count}} item', other: '{{count}} items' } },
  'activity.watchedTimes': { en: { one: 'Watched once', other: 'Watched {{count}} times' } },
} as const satisfies Record<string, PluralRow>

export type ActivityKey = keyof typeof ACTIVITY_STRINGS
export type ActivityCountKey = keyof typeof ACTIVITY_PLURALS

export function activityLang(language: string | null | undefined): ActivityLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function at(lang: ActivityLang, key: ActivityKey, params?: Record<string, string | number>): string {
  const row = ACTIVITY_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** A counted line, with the CLDR form of `lang` (English forms when that language has none yet). */
export function atCount(lang: ActivityLang, key: ActivityCountKey, count: number, params?: Record<string, string | number>): string {
  const row = ACTIVITY_PLURALS[key] as PluralRow
  const own = lang === 'en' ? undefined : row[lang]
  const forms = own ?? row.en
  const useLang = own ? lang : 'en'
  const cat = pluralCategory(useLang, count)
  return fill(forms[cat] ?? forms.other, { count, ...params })
}
