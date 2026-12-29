/* =========================================================
   "Do not nudge the same text twice in a session" (BRIEF 4.2).

   When a person taps "Post anyway", the text's hash is remembered in memory, and the same text is not asked about
   again until the app closes or the person signs out. Only a hash is kept, never the text, and nothing is stored on
   the device or logged. The server still decides again on the write.
   ========================================================= */
import { prepareText } from '@nibras/textmod-core'

/** A 53-bit string hash (cyrb53) as 14 hex digits. Not a secret: it only tells "same text" from "other text". */
export function textHash(text: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

/** The hash of the text as the check sees it (trimmed, cleaned); null for text that is not checked at all. */
export function hashOf(text: string): string | null {
  const p = prepareText(text)
  return p.ok ? textHash(p.value) : null
}

export interface NudgedSet {
  has(text: string): boolean
  add(text: string): void
  clear(): void
  readonly size: number
}

export function createNudgedSet(max = 200): NudgedSet {
  const set = new Set<string>()
  return {
    has(text) { const h = hashOf(text); return h !== null && set.has(h) },
    add(text) {
      const h = hashOf(text)
      if (h === null) return
      set.delete(h)
      set.add(h)
      if (set.size > max) { const oldest = set.values().next().value; if (oldest !== undefined) set.delete(oldest) }
    },
    clear() { set.clear() },
    get size() { return set.size },
  }
}
