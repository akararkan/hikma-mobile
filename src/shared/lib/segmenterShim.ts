/* =========================================================
   Intl.Segmenter shim (grapheme granularity only).

   packages/chat-core (docs/chat/BRIEF.md Appendix A) counts
   emoji with `new Intl.Segmenter(..., { granularity: 'grapheme' })`.
   Engines that lack it (older Hermes) get this small stand-in,
   built on the app's one grapheme splitter, so the shared chat
   logic runs unchanged everywhere. Installed once, only when
   missing; a native Segmenter is never replaced.
   ========================================================= */
import { graphemesFallback } from './graphemes.ts'

type Seg = { segment: string; index: number; input: string }

class GraphemeSegmenter {
  segment(input: string): Iterable<Seg> {
    const parts = graphemesFallback(String(input))
    let index = 0
    const out: Seg[] = parts.map(p => { const s = { segment: p, index, input }; index += p.length; return s })
    return out
  }
  resolvedOptions() { return { locale: 'und', granularity: 'grapheme' as const } }
}

export function installSegmenterShim(target: { Segmenter?: unknown } = Intl as unknown as { Segmenter?: unknown }): boolean {
  if (typeof target.Segmenter === 'function') return false
  target.Segmenter = GraphemeSegmenter
  return true
}

installSegmenterShim()
