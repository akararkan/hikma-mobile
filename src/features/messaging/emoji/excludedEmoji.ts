/* Emoji the app's own picker never offers (owner, 2026-12-26). The owner asked for every flag or sign of
   homosexuality or transgender identity to be taken out of the picker.

   Rules, not a hand list, so a new Unicode release is covered when tools/emoji/buildEmojiData.mjs is re-run:
     · the transgender sign ⚧, alone or inside a sequence (this also covers the transgender flag);
     · the rainbow pride flag (white flag + rainbow);
     · "couple with heart" and "kiss" between two men or two women;
     · family sequences whose two parents are two men or two women;
     · the pregnant man.
   Kept on purpose: the rainbow itself (weather), the gender-neutral couple, kiss and family emoji, and
   people holding hands.

   This only shapes the picker. Text that someone types with the phone's own keyboard is not changed.
   Pure module (no React), so the generator and the tests can import it. */

const ZWJ = 0x200D
const MAN = 0x1F468
const WOMAN = 0x1F469
const HEART = 0x2764
const TRANSGENDER_SIGN = 0x26A7
const WHITE_FLAG = 0x1F3F3
const RAINBOW = 0x1F308
const PREGNANT_MAN = 0x1FAC3
const CHILDREN = new Set([0x1F466, 0x1F467])   // boy, girl

/** The sequence's parts: code points without variation selectors and skin tones, split at the zero-width joiners. */
function partsOf(s: string): number[] {
  return [...s]
    .map(c => c.codePointAt(0) as number)
    .filter(n => n !== 0xFE0F && !(n >= 0x1F3FB && n <= 0x1F3FF))
}

export function isExcludedEmoji(s: string): boolean {
  const all = partsOf(s)
  if (all.includes(TRANSGENDER_SIGN)) return true
  if (all.includes(PREGNANT_MAN)) return true
  if (all[0] === WHITE_FLAG && all.includes(RAINBOW)) return true

  const parts = all.filter(n => n !== ZWJ)
  const first = parts[0], last = parts[parts.length - 1]
  const sameAdults = (a: number | undefined, b: number | undefined) => (a === MAN || a === WOMAN) && a === b
  /* 👨‍❤️‍👨 · 👩‍❤️‍👩 · 👨‍❤️‍💋‍👨 · 👩‍❤️‍💋‍👩 */
  if (parts.includes(HEART) && sameAdults(first, last)) return true
  /* 👨‍👨‍👦 … 👩‍👩‍👧‍👧: two parents of one sex, then children only */
  if (sameAdults(parts[0], parts[1]) && parts.length >= 3 && parts.slice(2).every(n => CHILDREN.has(n))) return true
  return false
}
