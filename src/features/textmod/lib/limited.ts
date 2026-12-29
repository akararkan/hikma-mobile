/* =========================================================
   How limited text is drawn (BRIEF 4.3), pure. The screen follows the server's flag, never a guess.

     reader  : the text is NOT rendered at all: one line "This may be hurtful." with Show. After Show it is plain
               (until the row leaves the screen).
     author  : the text is plain, with a small note "Hidden behind a warning for others" and "Ask for a review".
     guests  : the server never sends limited text to guests (DESIGN X6), so there is nothing to draw.
   ========================================================= */
export interface LimitedFlags {
  /** The server marked this text `limited`. */
  limited?: boolean | null
  /** The viewer wrote it. */
  mine?: boolean | null
  /** The server told the author (`limitedNote`). */
  limitedNote?: boolean | null
}

export type LimitedView =
  | { mode: 'plain' }
  | { mode: 'cover' }                       // the reader sees the cover until Show
  | { mode: 'author'; note: true }          // the author sees the text and the note

export function limitedView(f: LimitedFlags, shown: boolean): LimitedView {
  if (f.limited !== true) return { mode: 'plain' }
  if (f.mine === true) return { mode: 'author', note: true }
  return shown ? { mode: 'plain' } : { mode: 'cover' }
}

/** Where a line of preview text may come from: the generic words replace limited or held text. */
export function previewText(flags: { limited?: boolean | null; held?: boolean | null }, text: string, generic: string): string {
  return flags.limited === true || flags.held === true ? generic : text
}

/* ---- chat (BRIEF 4.6) ---- */
export interface ChatLimitedFlags { limited?: boolean | null; mine?: boolean | null; hint?: string | null }

export type ChatBubbleView =
  | { mode: 'plain'; hint: boolean }        // the sender may see the quiet hint under their own message
  | { mode: 'cover' }                       // the recipient sees a placeholder panel + Show, no text at all

export function chatBubbleView(f: ChatLimitedFlags, shown: boolean): ChatBubbleView {
  if (f.limited === true && f.mine !== true && !shown) return { mode: 'cover' }
  return { mode: 'plain', hint: f.mine === true && f.hint === 'mod.nudgeSent' }
}
