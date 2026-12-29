/* =========================================================
   Reel caption text — the rules the collapsed caption and the glass
   panel share.

   · splitCaption   tags (#…), mentions (@…) and links (https://…) as tappable
                    segments; everything else is plain text. The tag grammar is
                    the backend's (letters, marks, digits, `_`, ZWNJ; `#`, `＃`,
                    `﹟`) so Arabic / Sorani / Kurmanji tags are never cut mid-word.
   · paragraphs     a caption is rendered one paragraph per line so a mixed
                    Arabic + Latin caption gets its direction PER BLOCK
                    (the first strong letter of each), not one for the whole text.
   · captionNeedsMore  "See more" shows only when the caption really does not fit
                    in its collapsed lines (measured), with a length heuristic
                    only until the first measurement lands.
   · safeLinkUrl    a tapped link is opened only if it is http(s).
   · drawnRun       a tappable run wrapped in a bidi isolate, so `#usul` inside a
                    Sorani paragraph never turns into `usul#`.
   · paragraphDir   a paragraph's own direction (the first strong letter of its
                    words), because a paragraph built from tappable pieces cannot
                    be read by Text; a line of only tags follows the caption
                    (captionDir).

   Pure (no '@/' imports): node --test imports it directly.
   ========================================================= */

export type CaptionSegmentKind = 'text' | 'tag' | 'mention' | 'link'

export interface CaptionSegment {
  kind: CaptionSegmentKind
  /** The text as written (a tag keeps its `#`). */
  text: string
  /** tag → without the `#`; mention → without the `@`; link → the url; text → the text. */
  value: string
}

/* One split-and-keep pattern, odd indexes are the captures (the invariant the old
   renderer relied on). A `@` may not follow a word character or another `@`
   (so `a@b.com` is not a mention). `-` is not a handle character. */
const TOKEN = /(https?:\/\/[^\s<>"']+|[#＃﹟][\p{L}\p{M}\p{N}_‌]+|(?<![\p{L}\p{N}_@])@[A-Za-z0-9._]{2,50})/u
const HASH_START = /^[#＃﹟]/
/* Sentence punctuation that ends a URL in prose rather than being part of it. */
const URL_TRAIL = /[.,;:!?)\]}»”’'"،؛؟]+$/u

/** Split one paragraph (no newlines) into tappable segments. */
export function splitCaption(body: string | null | undefined): CaptionSegment[] {
  const text = String(body ?? '')
  if (!text) return []
  const out: CaptionSegment[] = []
  const parts = text.split(TOKEN)
  for (let i = 0; i < parts.length; i++) {
    let part = parts[i]
    if (part === '') continue
    if (i % 2 === 0) { out.push({ kind: 'text', text: part, value: part }); continue }

    if (/^https?:\/\//i.test(part)) {
      const trail = part.match(URL_TRAIL)?.[0] ?? ''
      const url = trail ? part.slice(0, part.length - trail.length) : part
      out.push({ kind: 'link', text: url, value: url })
      if (trail) out.push({ kind: 'text', text: trail, value: trail })
      continue
    }
    if (HASH_START.test(part) && part.length > 1) {
      out.push({ kind: 'tag', text: part, value: part.slice(1) })
      continue
    }
    if (part.startsWith('@') && part.length > 1) {
      out.push({ kind: 'mention', text: part, value: part.slice(1) })
      continue
    }
    out.push({ kind: 'text', text: part, value: part })
  }
  /* A link's trailing punctuation leaves two text pieces side by side — merge them. */
  const merged: CaptionSegment[] = []
  for (const seg of out) {
    const last = merged[merged.length - 1]
    if (seg.kind === 'text' && last?.kind === 'text') {
      last.text += seg.text
      last.value += seg.value
    } else merged.push(seg)
  }
  return merged
}

/** One entry per source line, so each paragraph chooses its own direction. Blank lines are kept
 *  as `''` (a spacer), runs of 3+ blank lines collapse to one, and the ends are trimmed. */
export function paragraphsOf(body: string | null | undefined): string[] {
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[ \t]+$/g, ''))
  const out: string[] = []
  for (const l of lines) {
    if (l === '' && out[out.length - 1] === '') continue
    out.push(l)
  }
  while (out.length && out[0] === '') out.shift()
  while (out.length && out[out.length - 1] === '') out.pop()
  return out
}

/* Bidi isolates (UAX #9): left-to-right isolate, first-strong isolate, pop. */
const LRI = '\u2066'
const FSI = '\u2068'
const PDI = '\u2069'

/** A segment as it is DRAWN: tags, mentions and links sit in their own bidi isolate, so they keep their shape inside a
 *  paragraph of the other direction. Links and @mentions are always left-to-right; a #tag takes the direction of its
 *  own first letter (an Arabic tag reads right-to-left, a Latin one left-to-right). Plain text is returned as written. */
export function drawnRun(seg: CaptionSegment): string {
  if (seg.kind === 'link' || seg.kind === 'mention') return `${LRI}${seg.text}${PDI}`
  if (seg.kind === 'tag') return `${FSI}${seg.text}${PDI}`
  return seg.text
}

const STRONG_LETTER = /\p{L}/u
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/

/* The direction of the WORDS of one paragraph (tags, mentions and links do not count), or null when it has none. */
function wordsDir(paragraph: string): 'ltr' | 'rtl' | null {
  const words = splitCaption(paragraph).filter(seg => seg.kind === 'text').map(seg => seg.text).join(' ')
  const m = STRONG_LETTER.exec(words)
  if (!m) return null
  return RTL_LETTER.test(m[0]) ? 'rtl' : 'ltr'
}

/** The caption's own direction: that of its first paragraph with words; the interface's when it has none. */
export function captionDir(body: string | null | undefined, uiDir: 'ltr' | 'rtl'): 'ltr' | 'rtl' {
  for (const p of paragraphsOf(body)) {
    const d = wordsDir(p)
    if (d) return d
  }
  return uiDir
}

/** A paragraph's base direction from the first strong letter of its words (the web's `dir="auto"`). A paragraph of
 *  only #tags / @mentions / links has no words of its own, so it follows `fallback` — the caption's direction — and a
 *  line of Latin tags under a Sorani caption stays on the right with it. */
export function paragraphDir(paragraph: string | null | undefined, fallback: 'ltr' | 'rtl'): 'ltr' | 'rtl' {
  return wordsDir(String(paragraph ?? '')) ?? fallback
}

/** Characters that fit two lines of the collapsed caption, before the first measurement lands. */
const FALLBACK_CHARS = 90

/**
 * Whether the collapsed caption needs a "See more".
 * @param measuredLines the real number of lines the full text takes at the caption's width (from an
 *   invisible twin's onTextLayout), or null before it has been measured.
 */
export function captionNeedsMore(measuredLines: number | null, body: string | null | undefined, maxLines = 2): boolean {
  const text = String(body ?? '').trim()
  if (!text) return false
  if (measuredLines != null) return measuredLines > maxLines
  const hardLines = text.split(/\r\n?|\n/).filter(l => l.trim() !== '').length
  return hardLines > maxLines || text.length > FALLBACK_CHARS
}

/** The collapsed caption's single line (2026-12-25, inline "more"): every paragraph run together with a space, so the
 *  one visible line starts with the caption's first words and the ellipsis cuts the rest. */
export function captionPreview(body: string | null | undefined): string {
  return paragraphsOf(body).filter(p => p.trim() !== '').map(p => p.trim()).join(' ')
}

/** A paragraph made only of #tags and @mentions — drawn as one tinted line in the open caption. */
export function isTagLine(paragraph: string | null | undefined): boolean {
  const segs = splitCaption(String(paragraph ?? '')).filter(seg => !(seg.kind === 'text' && seg.text.trim() === ''))
  return segs.length > 0 && segs.every(seg => seg.kind === 'tag' || seg.kind === 'mention')
}

/* "Video: Name · CC BY-SA 4.0 · Wikimedia Commons" and the like: an attribution, not part of the story. */
const CREDIT_LEAD = /^\s*(video|photo|photos|image|footage|music|audio|sound|source|sources|credit|credits)\s*[:：]/i
const CREDIT_MARK = /\bCC[\s-]?(BY|0)\b|creative commons|wikimedia commons|©/i

/** A credit / licence line — drawn smaller and quieter at the end of the open caption. */
export function isCreditLine(paragraph: string | null | undefined): boolean {
  const s = String(paragraph ?? '')
  return s.trim() !== '' && (CREDIT_LEAD.test(s) || CREDIT_MARK.test(s))
}

/** A link is opened only when it is a plain http(s) URL. Returns the URL to open, or null. */
export function safeLinkUrl(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim()
  if (!/^https?:\/\/[^\s]+$/i.test(s)) return null
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch { return null }
}
