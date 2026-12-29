/* =========================================================
   Message text rules of the chat style brief (§17) — pure.

     · Emoji-only: 1–3 emojis → NO bubble, shown large; more than 3 → a normal bubble.
     · Long text collapses after ~12 lines with "Read more".
     · Direction is decided PER MESSAGE from its first strong character (Arabic/Hebrew-script → RTL).
   ========================================================= */

/* Emoji-only counting is ONE rule, owned by packages/chat-core (docs/chat/BRIEF.md Appendix A): flags, families,
   skin tones and keycaps count as one each; any letter or digit makes the message not emoji-only. The shim gives
   engines without Intl.Segmenter (older Hermes) the grapheme splitter chat-core needs. */
import '../../../shared/lib/segmenterShim.ts'
import { emojiOnlyCount } from '../../../../packages/chat-core/src/chatCore.ts'

/** Number of emoji if the text is emoji-only (ignoring spaces), else 0. */
export function emojiCount(text: string | null | undefined): number {
  return emojiOnlyCount(String(text ?? ''))
}

export const isEmojiOnly = (text: string | null | undefined, max = 3): boolean => {
  const n = emojiCount(text)
  return n >= 1 && n <= max
}

/** Collapse a long message: more than `maxLines` real line breaks, or so many characters it can only be long. */
export const COLLAPSE_LINES = 12
export const COLLAPSE_CHARS = 640
export function shouldCollapse(text: string | null | undefined): boolean {
  const s = String(text ?? '')
  if (s.length < 200) return false
  return s.split('\n').length > COLLAPSE_LINES || s.length > COLLAPSE_CHARS
}

/** Per-message text direction from the first strong character (Arabic, Syriac, Thaana, Hebrew → rtl). */
const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/
const LTR_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿऀ-ॿ一-鿿]/
export function textDirection(text: string | null | undefined): 'rtl' | 'ltr' | 'auto' {
  for (const ch of String(text ?? '')) {
    if (RTL_CHAR.test(ch)) return 'rtl'
    if (LTR_CHAR.test(ch)) return 'ltr'
  }
  return 'auto'
}
