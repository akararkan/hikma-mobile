/* =========================================================
   "A sheet is open over the reel" (docs/guest/BRIEF.md 4.4:
   the reel keeps its place, pauses while the sheet is open and
   resumes on close).

   Tokens, not a boolean: the gate sheet and the settings sheet
   must both be gone before playback resumes, and a sheet that
   unmounts without closing cleanly must not leave a reel frozen.
   Same idea as shared/ui/sheetHost.
   ========================================================= */
const held = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => { for (const l of [...listeners]) { try { l() } catch { /* one bad listener must not stop the rest */ } } }

export const overlayStore = {
  acquire(id: string): void { if (!held.has(id)) { held.add(id); emit() } },
  release(id: string): void { if (held.delete(id)) emit() },
  isHeld: (): boolean => held.size > 0,
  subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } },
}
