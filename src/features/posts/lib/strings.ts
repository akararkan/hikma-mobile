/* =========================================================
   Edit and delete your own posts: the strings.

   ENGLISH ONLY, BY THE OWNER'S CHOICE (2026-12-26: "we don't need
   translation for now"). The catalog gate counts these gaps exactly
   (shared/i18n/__tests__/catalogs.test.mjs: 'post actions (POST_STRINGS)'),
   so a translator can add `ar` / `ckb` / `kmr` to a row later without
   touching a screen. The first block is the key list of the brief (4.5).

   Placeholders are {{name}}; counted lines are plural rows.
   ========================================================= */
import { pluralCategory, type PluralCategory } from '../../../shared/i18n/plural.ts'

export type PostLang = 'en' | 'ar' | 'ckb' | 'kmr'
type Row = { en: string; ar?: string; ckb?: string; kmr?: string }
type PluralRow = { en: Partial<Record<PluralCategory, string>> & { other: string } } & Partial<Record<Exclude<PostLang, 'en'>, Partial<Record<PluralCategory, string>> & { other: string }>>

export const POST_STRINGS = {
  /* ---- the brief's keys (BRIEF 4.5) ---- */
  'post.edit': { en: 'Edit' },
  'post.delete': { en: 'Delete' },
  'post.editTitle': { en: 'Edit post' },
  'post.save': { en: 'Save' },
  'post.saving': { en: 'Saving…' },
  'post.edited': { en: 'Edited' },
  'post.editedAt': { en: 'Edited {{time}}' },
  'post.discardTitle': { en: 'Discard your changes?' },
  'post.discard': { en: 'Discard' },
  'post.keepEditing': { en: 'Keep editing' },
  'post.deleteTitle': { en: 'Delete this post?' },
  'post.deleteBody': { en: 'It moves to Recently deleted for 30 days. After that it is gone for good.' },
  'post.deleted': { en: 'Post deleted' },
  'post.undo': { en: 'Undo' },
  'post.recentlyDeleted': { en: 'Recently deleted' },
  'post.restore': { en: 'Restore' },
  'post.deleteForever': { en: 'Delete forever' },
  'post.deleteForeverBody': { en: 'This can’t be undone.' },
  'post.restored': { en: 'Post restored' },
  'post.removeImage': { en: 'Remove this photo' },
  'post.cantRemoveLast': { en: 'A post needs at least one photo. Delete the post instead.' },
  'post.conflict': { en: 'This post changed on another device. Reload to edit.' },
  'post.offline': { en: 'No connection. Try again.' },
  'post.unavailable': { en: 'This post is no longer available.' },
  'post.deletedLive': { en: 'This post was deleted.' },
  'post.editFailed': { en: 'We couldn’t save your changes. Try again.' },
  'post.deleteFailed': { en: 'We couldn’t delete this. Try again.' },

  /* ---- menu and confirms ---- */
  'post.menu.copyText': { en: 'Copy text' },
  'post.menu.reply': { en: 'Reply' },
  'post.menu.report': { en: 'Report' },
  'post.menu.cancel': { en: 'Cancel' },
  'post.commentDeleteTitle': { en: 'Delete this comment?' },
  'post.commentDeleteBody': { en: 'Its replies are deleted with it. This can’t be undone.' },
  'post.commentDeleted': { en: 'Comment deleted' },
  'post.storyDeleteTitle': { en: 'Delete this story?' },
  'post.storyDeleteBody': { en: 'This can’t be undone.' },
  'post.storyDeleted': { en: 'Story deleted' },
  'post.deleteForeverTitle': { en: 'Delete forever?' },
  'post.deletedForever': { en: 'Deleted for good' },
  'post.restoreFailed': { en: 'We couldn’t restore this. Try again.' },
  'post.reload': { en: 'Reload' },
  'post.goBack': { en: 'Go back' },

  /* ---- Recently deleted ---- */
  'post.deletedHint': { en: 'Posts you delete stay here for 30 days.' },
  'post.deletedEmpty': { en: 'Nothing deleted' },
  'post.deletedEmptyBody': { en: 'Posts you delete will wait here for 30 days.' },
  'post.deletedLoadFailed': { en: 'We couldn’t load your deleted posts. Try again.' },
  'post.retry': { en: 'Try again' },
  'post.type.TEXT': { en: 'Text post' },
  'post.type.EMBEDDED': { en: 'Photo or video post' },
  'post.type.REEL': { en: 'Reel' },
  'post.type.VOICE_POST': { en: 'Voice post' },
  'post.type.REPOST': { en: 'Repost' },
  'post.type.other': { en: 'Post' },
  'post.removeFromSaved': { en: 'Remove from saved' },
  'post.removedFromSaved': { en: 'Removed from saved' },
  'post.unavailableTitle': { en: 'No longer available' },

  /* ---- the edit screen ---- */
  'post.editReel': { en: 'Edit reel' },
  'post.field.caption': { en: 'Caption' },
  'post.field.captionHint': { en: 'Say something…' },
  'post.coverInvalid': { en: 'This cover can’t be used. Pick another.' },
  'post.field.people': { en: 'People' },
  'post.field.peopleHint': { en: 'Mention someone' },
  'post.field.location': { en: 'Location' },
  'post.field.locationHint': { en: 'Add a location' },
  'post.field.clearLocation': { en: 'Clear location' },
  'post.field.audience': { en: 'Audience' },
  'post.field.audienceTitle': { en: 'Who can see this?' },
  'post.field.comments': { en: 'Comments' },
  'post.field.commentsOn': { en: 'Allow comments' },
  'post.field.commentsOff': { en: 'Comments are off' },
  'post.field.cover': { en: 'Cover' },
  'post.field.coverChange': { en: 'Choose a cover' },
  'post.field.layout': { en: 'Layout' },
  'post.audience.public': { en: 'Public' },
  'post.audience.publicNote': { en: 'Anyone on Nibras can see this post.' },
  'post.audience.followers': { en: 'Followers' },
  'post.audience.followersNote': { en: 'Only people who follow you.' },
  'post.audience.onlyMe': { en: 'Only me' },
  'post.audience.onlyMeNote': { en: 'Visible to you alone, a private note.' },
  'post.audience.caution': { en: 'Only you will see this post.' },
  'post.mediaLocked': { en: 'Photos and video can’t be changed. To change them, make a new post.' },
  'post.posted': { en: 'Posted {{when}}' },
  'post.cantEditTitle': { en: 'You can’t edit this post' },
  'post.cantEditBody': { en: 'Only its author can make changes.' },
  'post.wait': { en: 'Wait {{seconds}}s' },
  'post.saved': { en: 'Saved' },
  'post.photoRemoved': { en: 'Photo removed' },
  'post.emptyText': { en: 'A post needs some text.' },
  'post.photos': { en: 'Photos and alt text' },
  'post.coverFailed': { en: 'We couldn’t use that picture. Try another.' },
  'post.cancel': { en: 'Cancel' },
  'post.tagsNote': { en: 'Tags and mentions come from your text. Change them by editing it.' },
  'post.removeImageConfirm': { en: 'Remove this photo from the post?' },
} as const satisfies Record<string, Row>

export const POST_PLURALS = {
  'post.daysLeft': { en: { one: '{{count}} day left', other: '{{count}} days left' } },
  'post.lastDay': { en: { other: 'Last day' } },
} as const satisfies Record<string, PluralRow>

export type PostKey = keyof typeof POST_STRINGS
export type PostCountKey = keyof typeof POST_PLURALS

export function postLang(language: string | null | undefined): PostLang {
  const l = String(language || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l.startsWith('ckb') || l === 'ku' || l.startsWith('ku-')) return 'ckb'
  if (l.startsWith('kmr')) return 'kmr'
  return 'en'
}

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** The line for `key` in `lang`, English when that language has none yet. */
export function pt(lang: PostLang, key: PostKey, params?: Record<string, string | number>): string {
  const row = POST_STRINGS[key] as Row
  return fill(row[lang] ?? row.en, params)
}

/** A counted line, with the CLDR form of `lang` (English forms when that language has none yet). */
export function ptCount(lang: PostLang, key: PostCountKey, count: number, params?: Record<string, string | number>): string {
  const row = POST_PLURALS[key] as PluralRow
  const own = lang === 'en' ? undefined : row[lang]
  const forms = own ?? row.en
  const useLang = own ? lang : 'en'
  const cat = pluralCategory(useLang, count)
  return fill(forms[cat] ?? forms.other, { count, ...params })
}
