/* =========================================================
   Your activity, manage page (Posts / Comments / Likes): strings.

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need
   translation for now"; kept for this task, decision D13). Arabic,
   Sorani and Kurmanji readers see the English line. The catalog
   gate counts these gaps exactly (shared/i18n/__tests__/catalogs
   .test.mjs), so a translator can add `ar` / `ckb` / `kmr` to a row
   later without touching a screen.

   Same rules as lib/strings.ts: no sentence is built from
   fragments, counted lines are plural rows, placeholders are
   {{name}}. The brief's draft keys (activity.* in BRIEF 4.5) live
   here as manage.* so they cannot clash with the older page's keys.
   ========================================================= */
import { pluralCategory, type PluralCategory } from '../../../shared/i18n/plural.ts'
import { activityLang, type ActivityLang } from './strings.ts'

type Row = { en: string; ar?: string; ckb?: string; kmr?: string }
type PluralRow = { en: Partial<Record<PluralCategory, string>> & { other: string } } & Partial<Record<Exclude<ActivityLang, 'en'>, Partial<Record<PluralCategory, string>> & { other: string }>>

export const MANAGE_STRINGS = {
  'manage.title': { en: 'Your activity' },
  'manage.tab.posts': { en: 'Posts' },
  'manage.tab.comments': { en: 'Comments' },
  'manage.tab.likes': { en: 'Likes' },
  'manage.tabs': { en: 'Your activity sections' },

  'manage.sort': { en: 'Sort' },
  'manage.sort.desc': { en: 'Newest' },
  'manage.sort.asc': { en: 'Oldest' },
  'manage.filter.type': { en: 'Type' },
  'manage.filter.dates': { en: 'Dates' },
  'manage.filter.clear': { en: 'Clear filters' },
  'manage.filter.remove': { en: 'Remove filter: {{name}}' },
  'manage.type.all': { en: 'All' },
  'manage.type.post': { en: 'Posts' },
  'manage.type.reel': { en: 'Reels' },
  'manage.type.story': { en: 'Stories' },
  'manage.type.comment': { en: 'Comments' },
  'manage.type.reply': { en: 'Replies' },
  'manage.dates.any': { en: 'Any time' },
  'manage.dates.last7': { en: 'Last 7 days' },
  'manage.dates.last30': { en: 'Last 30 days' },
  'manage.dates.thisYear': { en: 'This year' },
  'manage.dates.custom': { en: 'Custom range' },
  'manage.dates.from': { en: 'From (YYYY-MM-DD)' },
  'manage.dates.to': { en: 'To (YYYY-MM-DD)' },
  'manage.dates.apply': { en: 'Apply' },
  'manage.dates.invalid': { en: 'Enter two real dates as YYYY-MM-DD, the first on or before the second.' },

  'manage.select': { en: 'Select' },
  'manage.cancel': { en: 'Cancel' },
  'manage.selectAll': { en: 'Select all' },
  'manage.selectNone': { en: 'Deselect all' },
  'manage.limit100': { en: 'You can select up to 100 at a time' },
  'manage.a11y.select': { en: 'Select {{name}}' },

  'manage.action.open': { en: 'Open' },
  'manage.action.openPost': { en: 'Open post' },
  'manage.action.edit': { en: 'Edit' },
  'manage.action.delete': { en: 'Delete' },
  'manage.action.unlike': { en: 'Unlike' },
  'manage.action.remove': { en: 'Remove' },
  'manage.action.changeAudience': { en: 'Change who can see it' },
  'manage.a11y.more': { en: 'More options for {{name}}' },
  'manage.a11y.removeUnavailable': { en: 'Remove this item from your list' },

  'manage.confirm.deleteStory': { en: 'Delete this story?' },
  'manage.confirm.storiesFinal': { en: 'Stories are deleted for good. This can’t be undone.' },
  'manage.confirm.storiesAlso': { en: 'Stories are deleted for good.' },
  'manage.confirm.postsAndReels': { en: 'Posts and reels move to Recently deleted for 30 days.' },

  'manage.unavailable': { en: 'This post is no longer available' },
  'manage.review.under': { en: 'Under review' },
  'manage.review.removed': { en: 'Removed by moderators' },
  'manage.audience.public': { en: 'Public' },
  'manage.audience.followers': { en: 'Followers' },
  'manage.audience.only_me': { en: 'Only me' },
  'manage.kind.post': { en: 'Post' },
  'manage.kind.reel': { en: 'Reel' },
  'manage.kind.story': { en: 'Story' },
  'manage.kind.comment': { en: 'Comment' },
  'manage.kind.reply': { en: 'Reply' },
  'manage.row.edited': { en: 'Edited' },

  'manage.undo': { en: 'Undo' },
  'manage.toast.deleteFailed': { en: 'Couldn’t delete. Nothing was changed.' },
  'manage.toast.removeFailed': { en: 'Couldn’t finish that, so it’s back in your list.' },
  'manage.toast.doneSkipped': { en: '{{done}} done, {{skipped}} skipped' },
  'manage.toast.restoreSkipped': { en: '{{done}} restored, {{skipped}} couldn’t be restored' },
  'manage.toast.cannotUndo': { en: 'Can’t be undone. They may be gone for good.' },
  'manage.toast.undoFailed': { en: 'Couldn’t undo. You can still restore posts from Recently deleted.' },
  'manage.toast.offline': { en: 'No connection. Try again.' },
  'manage.toast.commentSaved': { en: 'Comment updated' },

  'manage.empty.title': { en: 'Nothing here yet' },
  'manage.empty.posts': { en: 'Posts, reels and stories you publish show up here.' },
  'manage.empty.comments': { en: 'Comments and replies you write show up here.' },
  'manage.empty.likes': { en: 'Posts, reels and comments you like show up here.' },
  'manage.empty.action': { en: 'Go to the feed' },
  'manage.empty.filtered': { en: 'No results for these filters' },
  'manage.error': { en: 'Couldn’t load. Try again.' },
  'manage.error.busy': { en: 'Too many requests. Try again in a moment.' },
  'manage.retry': { en: 'Try again' },
  'manage.loadMoreFailed': { en: 'Couldn’t load more' },
  'manage.offline': { en: 'You’re offline. Showing what was loaded last.' },
  'manage.end': { en: 'That’s everything' },
  'manage.recentlyDeleted': { en: 'Recently deleted' },
  'manage.recentlyDeletedHint': { en: 'Posts you deleted stay there for 30 days' },
  'manage.hubRow': { en: 'Your posts, comments and likes' },
  'manage.hubRowHint': { en: 'See, edit and delete what you did' },
} as const satisfies Record<string, Row>

export const MANAGE_PLURALS = {
  'manage.selected': { en: { one: '{{count}} selected', other: '{{count}} selected' } },
  'manage.confirm.deleteItems': { en: { one: 'Delete this item?', other: 'Delete {{count}} items?' } },
  'manage.confirm.deleteComments': { en: { one: 'Delete this comment?', other: 'Delete {{count}} comments?' } },
  'manage.confirm.unlikeItems': { en: { one: 'Unlike this item?', other: 'Unlike {{count}} items?' } },
  'manage.confirm.postsRecoverable': { en: { one: 'It moves to Recently deleted for 30 days.', other: 'They move to Recently deleted for 30 days.' } },
  'manage.confirm.repliesGo': { en: { one: 'Replies to it are removed too.', other: 'Replies to them are removed too.' } },
  'manage.toast.deleted': { en: { one: '{{count}} deleted', other: '{{count}} deleted' } },
  'manage.toast.unliked': { en: { one: '{{count}} unliked', other: '{{count}} unliked' } },
  'manage.toast.removed': { en: { one: '{{count}} removed', other: '{{count}} removed' } },
  'manage.toast.restored': { en: { one: '{{count}} restored', other: '{{count}} restored' } },
  'manage.items': { en: { one: '{{count}} item', other: '{{count}} items' } },
} as const satisfies Record<string, PluralRow>

export type ManageKey = keyof typeof MANAGE_STRINGS
export type ManageCountKey = keyof typeof MANAGE_PLURALS

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function mt(lang: ActivityLang, key: ManageKey, params?: Record<string, string | number>): string {
  const row = MANAGE_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** A counted line, with the CLDR form of `lang` (English forms when that language has none yet). */
export function mtn(lang: ActivityLang, key: ManageCountKey, count: number, params?: Record<string, string | number>): string {
  const row = MANAGE_PLURALS[key] as PluralRow
  const own = lang === 'en' ? undefined : row[lang]
  const forms = own ?? row.en
  const useLang = own ? lang : 'en'
  const cat = pluralCategory(useLang, count)
  return fill(forms[cat] ?? forms.other, { count, ...params })
}

export { activityLang }
