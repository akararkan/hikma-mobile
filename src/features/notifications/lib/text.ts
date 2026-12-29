/* =========================================================
   Notification text (brief §3.4, §6.6, §8): built from KEYS with
   plural-aware formatting — never string concatenation.

     1 actor        "Aryan liked your post"
     2 actors       "Aryan and Dilan liked your post"
     3+ actors      "Aryan, Dilan and 5 others liked your post"

   Names are bidi-isolated so a Latin name inside an Arabic/Sorani
   sentence does not scramble the order. `t` is i18next's `t` (or any
   function with that shape — the tests pass a fake).
   ========================================================= */
import { pluralCategory } from '../../../shared/i18n/plural.ts'
import type { NotificationType } from './catalogue.ts'

export type Translate = (key: string, opts?: Record<string, unknown>) => string

const FSI = '⁨'   // first-strong isolate
const PDI = '⁩'   // pop directional isolate

/** Wrap a (user-controlled) display name so its direction cannot leak into the sentence. */
export const isolate = (name: string): string => `${FSI}${name}${PDI}`

/** A plural message: tries `<base>.<category>`; falls back to a plain string at `<base>`. */
export function tp(t: Translate, base: string, count: number, lang: string, params: Record<string, unknown> = {}): string {
  const cat = pluralCategory(lang, count)
  const withCount = { ...params, count }
  const specific = t(`${base}.${cat}`, { ...withCount, defaultValue: '' })
  if (specific) return specific
  const other = t(`${base}.other`, { ...withCount, defaultValue: '' })
  if (other) return other
  return t(base, withCount)
}

/** "Aryan" · "Aryan and Dilan" · "Aryan, Dilan and 5 others". `count` is the TOTAL number of actors. */
export function actorsLabel(t: Translate, lang: string, names: readonly string[], count: number): string {
  const n = Math.max(count, names.length, 1)
  const [a = '', b = ''] = names.map(isolate)
  if (n === 1) return t('notif.actors.one', { a })
  if (n === 2 || names.length < 2) return t('notif.actors.two', { a, b })
  return tp(t, 'notif.actors.more', n - 2, lang, { a, b })
}

/** Catalogue type → locale key under `notif.line`. */
const LINE_KEY: Readonly<Record<NotificationType, string>> = {
  'chat.message': 'message', 'chat.group_message': 'groupMessage', 'chat.mention': 'chatMention', 'chat.request': 'request',
  'social.comment': 'comment', 'social.reply': 'reply', 'social.mention': 'mention', 'social.like': 'like',
  'social.follow': 'follow', 'social.follow_request': 'followRequest', 'social.follow_accepted': 'followAccepted',
  'social.tag': 'tag', 'story.reaction': 'storyReaction', 'story.mention': 'storyMention', 'share.received': 'share',
  'content.published': 'published', 'content.review': 'review', 'friend.activity': 'friendActivity',
  'security.login': 'login', 'system.announcement': 'announcement',
}

/** The full row sentence for a typed notification. Types without an actor ("Your post is live") ignore the names. */
export function notificationLine(t: Translate, lang: string, type: string, names: readonly string[], count: number): string {
  const key = (LINE_KEY as Record<string, string>)[type] ?? 'generic'
  const actors = actorsLabel(t, lang, names, count)
  return tp(t, `notif.line.${key}`, Math.max(count, 1), lang, { actors })
}

/** Relative time: now · 5m · 3h · 2d · then a date (§6.2). `fullDate` is the caller's Intl formatter. */
export function relativeTime(t: Translate, then: number, now: number, fullDate: (d: Date) => string): string {
  const s = Math.max(0, Math.floor((now - then) / 1000))
  if (s < 60) return t('notif.time.now')
  const m = Math.floor(s / 60)
  if (m < 60) return t('notif.time.minutes', { n: m })
  const h = Math.floor(m / 60)
  if (h < 24) return t('notif.time.hours', { n: h })
  const d = Math.floor(h / 24)
  if (d < 7) return t('notif.time.days', { n: d })
  return fullDate(new Date(then))
}

/** ONE accessible label per row (§6.6): "Aryan and 2 others liked your post, 5m, unread". */
export function rowAccessibilityLabel(t: Translate, line: string, time: string, unread: boolean): string {
  return t('notif.a11y.row', { line, time, state: t(unread ? 'notif.a11y.unread' : 'notif.a11y.read') })
}
