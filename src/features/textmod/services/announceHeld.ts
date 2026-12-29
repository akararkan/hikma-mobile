/* =========================================================
   One shared answer to "did the server hold this write?" for every write site that has no composer notice of its
   own (edit sheets, save buttons). A 2xx whose body says `held: true` is NOT published (docs/moderation/DESIGN.md 3):
   the call site must not show "Saved" / "Updated", must not broadcast the new text to lists, and must not count it.

     if (announceHeld(res)) { ...close the sheet, change nothing else... ; return }

   It shows the one hold sentence (mod.hold) as a toast and returns true. Sites that draw a composer notice use
   `useWriteNotices().noteHeld(res)` instead; both read the same `heldWrite` rule. A plain `null` / `undefined` (a 204)
   is never held.
   ========================================================= */
import { toast } from '@/shared/ui'
import { heldWrite } from '../lib/refusal'

export function announceHeld(res: unknown): boolean {
  const h = heldWrite(res)
  if (!h) return false
  toast.info(h.text)
  return true
}
