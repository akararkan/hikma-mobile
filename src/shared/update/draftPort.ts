/* =========================================================
   Draft flushers (docs/update/BRIEF.md 4.8): "the app saves drafts
   first" before a forced update screen covers a composer.

   A composer that keeps unsent text in memory registers a function
   that writes it into ITS OWN existing draft store (chat text drafts,
   the create-flow drafts). The update host calls flushDrafts() once,
   just before the force screen appears. Nothing is sent anywhere.
   ========================================================= */
const flushers = new Set<() => void>()

/** Register a function that saves this composer's unsent text. Returns the function that unregisters it. */
export function registerDraftFlusher(fn: () => void): () => void {
  flushers.add(fn)
  return () => { flushers.delete(fn) }
}

/** Save every registered draft. One failing composer never stops the others. */
export function flushDrafts(): number {
  let n = 0
  for (const fn of [...flushers]) { try { fn(); n++ } catch { /* a draft that cannot be saved is not worth a crash */ } }
  return n
}
