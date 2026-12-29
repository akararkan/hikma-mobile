/* Replies, Facebook style (owner, 2026-12-26: "in every reply in comments add the replied user username in the
   comment"). Tapping Reply starts the draft with "@username " of the person answered. It is ordinary text: the
   writer can delete it, it is saved with the reply (so it survives a reload, unlike a display-only prefix), and the
   server's mention rules apply to it. The server never tells that person twice: they get "replied to your comment",
   and the mention scan leaves them out (CassandraCommentService.publishComment, MentionService).

   Every comment surface (posts, the post thread screen, reels, research, Q&A) goes through these three helpers, so
   switching the reply target, cancelling and rendering behave the same everywhere. */

const clean = (handle?: string | null) => (handle || '').trim().replace(/^@+/, '')

const startsWith = (text: string, handle: string) => {
  if (!handle) return false
  const head = text.slice(0, handle.length + 1)
  if (head.toLowerCase() !== `@${handle}`.toLowerCase()) return false
  const next = text.charAt(handle.length + 1)
  return next === '' || /\s/.test(next)
}

/** True when `text` already opens with "@handle" (any case), as a whole word. */
export function opensWithMention(text: string | null | undefined, handle?: string | null): boolean {
  return startsWith(text || '', clean(handle))
}

/**
 * The draft after tapping Reply on `handle`'s comment. Puts "@handle " first; swaps out the previous target's
 * "@previous " when the writer moves to another comment; never doubles it; keeps whatever else was typed. A blank
 * handle (a deleted account) leaves the draft alone.
 */
export function withReplyMention(draft: string, handle?: string | null, previous?: string | null): string {
  const h = clean(handle)
  if (!h) return draft
  let rest = draft || ''
  const prev = clean(previous)
  if (prev && startsWith(rest, prev)) rest = rest.slice(prev.length + 1).replace(/^\s+/, '')
  if (startsWith(rest, h)) return rest.charAt(h.length + 1) === '' ? `${rest} ` : rest
  return `@${h} ${rest}`
}

/** The draft after cancelling the reply: the "@handle " it added goes; anything typed after it stays. */
export function withoutReplyMention(draft: string, handle?: string | null): string {
  const h = clean(handle)
  const text = draft || ''
  if (!h || !startsWith(text, h)) return text
  return text.slice(h.length + 1).replace(/^\s+/, '')
}

/**
 * The text to show for a reply. A reply written with this flow already opens with "@handle"; an older one that the
 * app only knows the target of (`replyToHandle`) gets it in front, so the person answered is always named once.
 */
export function replyDisplayText(body: string | null | undefined, replyToHandle?: string | null): string {
  const text = body || ''
  const h = clean(replyToHandle)
  if (!h || startsWith(text, h)) return text
  return `@${h} ${text}`
}
