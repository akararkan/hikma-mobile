/* =========================================================
   Hashtags — the client twin of the backend's TagExtractor
   (docs/search/TAG_SEARCH.md §4.3), so the caption the author
   typed, the chips the reader sees and the tags the server
   stores agree on what a tag is.

   A tag is `#` + letters, combining marks, digits, underscore and
   ZWNJ (U+200C — Persian / Kurdish writing needs it inside words).
   It ends at whitespace or punctuation. The full-width ＃ and small
   ﹟ hash signs that Arabic / CJK keyboards produce count as `#`
   (the server folds them with NFKC). A hash glued to a preceding
   word character, `&` or `/` is not a tag (`C#`, `a&#39;`, URLs).

   The legacy client pattern `#[\p{L}\p{N}_]` stopped at the first
   combining mark or ZWNJ, so `#ڕەمەزان` and `#کتێب‌خانە` were cut
   mid-word; this module fixes that without changing anything the
   backend stores.

   Pure: no React, no RN. Tested with `node --test`.
   ========================================================= */

/** The hash signs a keyboard can produce. */
const HASH = '#\\uFF03\\uFE5F'
/** What may follow the hash. */
const BODY = '\\p{L}\\p{M}\\p{N}_\\u200C'
/** What may NOT directly precede a hash for it to count as a tag. */
const GUARD = '\\p{L}\\p{M}\\p{N}_&/'

/** Max tags stored per item (backend `TagExtractor.MAX_TAGS`). */
export const MAX_TAGS = 30
/** Rank weight slots: 1–5 full, 6–10 half, the rest stored but not ranked. */
export const FULL_WEIGHT_SLOTS = 5
export const HALF_WEIGHT_SLOTS = 10

/** The source of the matching expression, for callers that need to compose it
 *  (group 1 = the guard character, group 2 = the tag body). */
export const HASHTAG_SOURCE = `(^|[^${GUARD}])[${HASH}]([${BODY}]{1,100})`

export const slotWeight = (position: number): number =>
  position <= FULL_WEIGHT_SLOTS ? 1 : position <= HALF_WEIGHT_SLOTS ? 0.5 : 0

/** Identity key: NFKC, lower-case (never locale-dependent), ZWNJ and `_` removed. */
export function tagIdentity(body: string): string {
  return String(body || '').normalize('NFKC').toLowerCase().replace(/[‌_]/g, '')
}

/** The backend rejects empty, digits-only and one-character tags; the author
 *  should not be shown a chip for something the server will drop. */
export function isTaggable(body: string): boolean {
  const id = tagIdentity(body)
  return [...id].length >= 2 && [...id].length <= 64 && /\p{L}/u.test(id)
}

export type HashtagSegment = { kind: 'text'; text: string } | { kind: 'tag'; text: string; tag: string }

/** Split `text` into plain runs and tag runs. Round-trips: concatenating every
 *  segment's `text` reproduces the input exactly. `tag` is the body without
 *  the hash sign (display form — ZWNJ kept). */
export function splitHashtags(text: string): HashtagSegment[] {
  const src = String(text ?? '')
  const out: HashtagSegment[] = []
  const re = new RegExp(HASHTAG_SOURCE, 'gu')
  let last = 0
  let buf = ''
  const flush = () => { if (buf) { out.push({ kind: 'text', text: buf }); buf = '' } }
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const guard = m[1] ?? ''
    const start = m.index + guard.length
    const body = m[2]!
    if (!isTaggable(body)) {
      // Not a tag: keep it as text and let the scan continue after the hash.
      re.lastIndex = start + 1
      continue
    }
    buf += src.slice(last, start)
    flush()
    out.push({ kind: 'tag', text: src.slice(start, m.index + m[0].length), tag: body })
    last = m.index + m[0].length
  }
  buf += src.slice(last)
  flush()
  return out.length ? out : [{ kind: 'text', text: src }]
}

export interface ExtractedTag { display: string; key: string; position: number; weight: number }

/** Tags in the author's order, de-duplicated by identity, at most `max`. */
export function extractHashtags(text: string, max: number = MAX_TAGS): ExtractedTag[] {
  const seen = new Map<string, ExtractedTag>()
  for (const s of splitHashtags(text)) {
    if (s.kind !== 'tag') continue
    const key = tagIdentity(s.tag)
    if (seen.has(key)) continue
    if (seen.size >= max) break
    const position = seen.size + 1
    seen.set(key, { display: s.tag, key, position, weight: slotWeight(position) })
  }
  return [...seen.values()]
}

/** The caption with its tags removed — what the server treats as text. */
export function withoutHashtags(text: string): string {
  return splitHashtags(text).map(s => (s.kind === 'tag' ? ' ' : s.text)).join('').replace(/\s{2,}/g, ' ').trim()
}

/* ---------- the tag being typed (composer autocomplete) ---------- */

export interface TagToken { start: number; end: number; query: string }

const BODY_CHAR = new RegExp(`[${BODY}]`, 'u')
const HASH_CHAR = new RegExp(`[${HASH}]`, 'u')
const GUARD_CHAR = new RegExp(`[${GUARD}]`, 'u')

/** The `#word` the caret is inside or right after, or null. `start` is the
 *  index of the hash sign, `end` the caret, `query` the typed body (possibly
 *  empty right after `#`). */
export function tagTokenAt(text: string, caret: number): TagToken | null {
  const s = String(text ?? '')
  const at = Math.max(0, Math.min(caret, s.length))
  let i = at
  // Walk back over body characters. Astral letters come as surrogate pairs; the
  // property escapes need the whole code point, so step by code point.
  while (i > 0) {
    const prev = s.slice(Math.max(0, i - 2), i)
    const cp = [...prev].pop()!
    if (!BODY_CHAR.test(cp)) break
    i -= cp.length
  }
  if (i === 0) return null
  const hash = s[i - 1]!
  if (!HASH_CHAR.test(hash)) return null
  const before = [...s.slice(0, i - 1)].pop()
  if (before && GUARD_CHAR.test(before)) return null
  const query = s.slice(i, at)
  if ([...query].length > 100) return null
  return { start: i - 1, end: at, query }
}

/** Replace the typed token with a chosen tag and a trailing space; returns the
 *  new text and where the caret should go. */
export function applyTagSuggestion(text: string, token: TagToken, key: string): { text: string; caret: number } {
  const body = String(key || '').replace(/^[#＃﹟]+/, '')
  const rest = text.slice(token.end)
  const spacer = /^\s/.test(rest) ? '' : ' '
  const next = `${text.slice(0, token.start)}#${body}${spacer}${rest}`
  return { text: next, caret: token.start + 1 + body.length + 1 }
}

/** Append `#key` to a caption if it is not already there (auto-tag chips). */
export function appendTag(text: string, key: string): string {
  const body = String(key || '').replace(/^[#＃﹟]+/, '')
  if (!body) return text
  const id = tagIdentity(body)
  if (extractHashtags(text, 1000).some(t => t.key === id)) return text
  const sep = !text || /\s$/.test(text) ? '' : ' '
  return `${text}${sep}#${body}`
}
