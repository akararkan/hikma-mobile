/* =========================================================
   Grapheme splitting for engines without Intl.Segmenter.
   Moved from features/reels/lib/viewerText.ts so the chat
   shim (segmenterShim.ts) and the reels text rules share ONE
   splitter. Pure; no imports.
   ========================================================= */

const isMark = (ch: string) => /\p{M}/u.test(ch)
const isRegional = (cp: number) => cp >= 0x1F1E6 && cp <= 0x1F1FF
const isModifier = (cp: number) => cp >= 0x1F3FB && cp <= 0x1F3FF
const isTag = (cp: number) => cp >= 0xE0020 && cp <= 0xE007F

/** Fallback splitter for engines without Intl.Segmenter (UAX #29 shape, enough for names). */
export function graphemesFallback(s: string): string[] {
  const out: string[] = []
  let prevCp = 0
  let riOpen = false
  for (const ch of Array.from(s)) {
    const cp = ch.codePointAt(0)!
    const extend =
      isMark(ch) || cp === 0x200C || cp === 0x200D || cp === 0xFE0E || cp === 0xFE0F
      || isModifier(cp) || isTag(cp) || prevCp === 0x200D
      || (isRegional(cp) && riOpen)
    if (out.length && extend) {
      out[out.length - 1] += ch
      riOpen = isRegional(cp) ? false : riOpen
    } else {
      out.push(ch)
      riOpen = isRegional(cp)
    }
    prevCp = cp
  }
  return out
}
