/* =========================================================
   Search highlights — `highlights[].ranges` from the server are
   `[start, end)` pairs in UTF-16 code units of the RETURNED
   caption (docs/search/TAG_SEARCH.md §7). This module turns a
   caption + ranges into render segments, defensively: ranges are
   untrusted wire data, so they are clamped, sorted, merged, and
   never allowed to split a surrogate pair (an emoji cut in half
   renders as a replacement glyph).

   Direction is decided PER TEXT BLOCK (spec §9), not per screen:
   a Latin tag inside an Arabic caption must render correctly, and
   an Arabic caption inside an English UI must read right-to-left.

   Pure. Tested with `node --test`.
   ========================================================= */

export interface Segment { text: string; hit: boolean }

type Range = readonly [number, number]

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

/** Clamp, drop, sort, merge and surrogate-align raw `[start, end)` pairs. */
export function cleanRanges(text: string, ranges: readonly (readonly number[])[] | null | undefined): Range[] {
  const len = text.length
  const out: [number, number][] = []
  for (const r of ranges ?? []) {
    if (!r || r.length < 2) continue
    let a = Math.trunc(Number(r[0]))
    let b = Math.trunc(Number(r[1]))
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue
    a = Math.max(0, Math.min(a, len))
    b = Math.max(0, Math.min(b, len))
    if (b <= a) continue
    if (a > 0 && isLow(text.charCodeAt(a)) && isHigh(text.charCodeAt(a - 1))) a -= 1
    if (b < len && isLow(text.charCodeAt(b)) && isHigh(text.charCodeAt(b - 1))) b += 1
    out.push([a, b])
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const merged: [number, number][] = []
  for (const r of out) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }
  return merged
}

/** Caption → alternating plain / hit segments. Concatenating `text` of every
 *  segment reproduces the input. */
export function highlightSegments(text: string, ranges: readonly (readonly number[])[] | null | undefined): Segment[] {
  const s = String(text ?? '')
  const rs = cleanRanges(s, ranges)
  if (!rs.length) return s ? [{ text: s, hit: false }] : []
  const out: Segment[] = []
  let at = 0
  for (const [a, b] of rs) {
    if (a > at) out.push({ text: s.slice(at, a), hit: false })
    out.push({ text: s.slice(a, b), hit: true })
    at = b
  }
  if (at < s.length) out.push({ text: s.slice(at), hit: false })
  return out
}

/** Ranges for a field out of the server's `highlights` list (all entries for it, concatenated). */
export function rangesFor(highlights: { field: string; ranges: readonly (readonly number[])[] }[] | null | undefined, field: string): (readonly number[])[] {
  const out: (readonly number[])[] = []
  for (const h of highlights ?? []) if (h && h.field === field) out.push(...(h.ranges ?? []))
  return out
}

/* ---------- direction of one block of text ---------- */

const RTL_CHAR = /[֐-׿؀-ۿݐ-ݿࢠ-ࣿיִ-﷿ﹰ-﻿]/
const LTR_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/

/** First strong character decides (the Unicode bidi default). Neutral text
 *  (digits, emoji, punctuation) falls back to `fallback`. */
export function directionOf(text: string, fallback: 'ltr' | 'rtl' = 'ltr'): 'ltr' | 'rtl' {
  for (const ch of String(text ?? '')) {
    if (RTL_CHAR.test(ch)) return 'rtl'
    if (LTR_CHAR.test(ch)) return 'ltr'
  }
  return fallback
}

const FSI = '⁨'
const PDI = '⁩'

/** Wrap a name / tag inserted into a sentence in first-strong isolates so its
 *  direction cannot reorder the words around it ("Showing results for {query}"). */
export const isolate = (s: string): string => `${FSI}${s}${PDI}`
