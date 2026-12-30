/* =========================================================
   Your activity, manage page: the words on a row.

   Pure. A row is: a title (my caption or my comment, up to two
   lines), one quiet sub line (whose post it is on, with a short
   preview of it), and a meta line (date, kind, who can see it).
   Nothing here builds a sentence out of pieces: a row's meaning
   comes from layout, a small kind badge and the labels below.
   ========================================================= */
import { dayMonthLabel } from './format.ts'
import { mt } from './manageStrings.ts'
import type { ActivityLang } from './strings.ts'
import type { ManageItem } from './manageWire.ts'

/** The first `lines` non-empty lines of a text, joined by a space (a text post shows its first lines). */
export function firstLines(s: string | null | undefined, lines = 2, max = 160): string {
  const parts = (s ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, lines)
  const out = parts.join(' ')
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out
}

export interface RowText {
  title: string
  /** One muted line under the title, or null. */
  subtitle: string | null
  /** Small labels after the date: "Reel", "Public", "Under review"… in this order. */
  meta: string[]
  date: string
  /** What a screen reader gets, in one go. */
  label: string
}

export function describeRow(lang: ActivityLang, item: ManageItem, timeZone: string, nowMs: number): RowText {
  const date = dayMonthLabel(item.at, timeZone, nowMs)
  const kindLabel = mt(lang, `manage.kind.${item.kind}` as 'manage.kind.post')
  const meta: string[] = []
  let title = ''
  let subtitle: string | null = null

  if (!item.available) {
    title = mt(lang, 'manage.unavailable')
    /* An unavailable comment still shows my own words: they are mine, and it is how I know which one to remove. */
    subtitle = item.tab === 'comments' && item.comment?.text ? firstLines(item.comment.text, 1, 100) : null
  } else if (item.tab === 'posts') {
    title = firstLines(item.content?.caption, 2) || kindLabel
    if (item.kind !== 'post') meta.push(kindLabel)
    if (item.audience && item.kind !== 'story') meta.push(mt(lang, `manage.audience.${item.audience}` as 'manage.audience.public'))
  } else {
    const owner = item.content?.author?.name || ''
    const preview = firstLines(item.content?.caption, 1, 90)
    const where = [owner, preview].filter(Boolean).join(' · ')
    if (item.tab === 'comments') {
      title = firstLines(item.comment?.text, 2) || kindLabel
      subtitle = where || null
      if (item.kind === 'reply') meta.push(kindLabel)
    } else if (item.kind === 'comment') {
      title = firstLines(item.comment?.text, 2) || kindLabel
      subtitle = where || null
      meta.push(kindLabel)
    } else {
      title = preview || owner || kindLabel
      subtitle = preview && owner ? owner : null
      if (item.kind === 'reel') meta.push(kindLabel)
    }
  }
  if (item.reviewState === 'under_review') meta.push(mt(lang, 'manage.review.under'))
  else if (item.reviewState === 'removed') meta.push(mt(lang, 'manage.review.removed'))
  if (item.editedAt != null && item.available && item.tab !== 'likes') meta.push(mt(lang, 'manage.row.edited'))

  const label = [title, subtitle, date, ...meta].filter(Boolean).join(', ')
  return { title, subtitle, meta, date, label }
}
