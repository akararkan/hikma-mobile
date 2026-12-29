/* =========================================================
   "What's new" lines (docs/update/BRIEF.md 4.2, 5.8): the person's
   language, then English, then any other; plain text only.

   The text was already cleaned by parsePolicy (control characters,
   bidirectional controls and zero-width characters out, spaces
   collapsed, 140 characters, 5 lines). Here it is picked for the
   language and kept to what the sheet may show. It is drawn as a
   Text and NEVER as Markdown, HTML or a link: an address in a note is
   just letters.
   ========================================================= */
import { pickNotes, type VersionPolicy } from '@nibras/update-core'
import type { UpdateLang } from './strings'

export const MAX_LINES = 5

export function notesFor(policy: VersionPolicy | null, lang: UpdateLang | string): readonly string[] {
  if (!policy) return []
  return pickNotes(policy.notes, lang).slice(0, MAX_LINES)
}
