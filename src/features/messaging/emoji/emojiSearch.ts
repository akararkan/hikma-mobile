/* Emoji search (docs/chat/BRIEF.md §14) — pure, so it is tested in Node. */
import { EMOJI_GROUPS, EMOJI_NAMES } from './emojiData.ts'

/** Every word of the query must appear in the emoji's name; results keep the grid's order. */
export function searchEmoji(query: string, limit = 160): string[] {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const out: string[] = []
  for (const g of EMOJI_GROUPS) for (const e of g.emoji) {
    const name = EMOJI_NAMES[e]
    if (name && words.every(w => name.includes(w))) { out.push(e); if (out.length >= limit) return out }
  }
  return out
}
