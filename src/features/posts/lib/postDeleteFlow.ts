/* =========================================================
   postDeleteFlow — delete with Undo, as a small state machine with
   everything outside it injected (so node --test drives it with fakes;
   post-actions BRIEF 4.3, E10, E14).

     delete(id)   the post leaves every list AT ONCE (optimistic, through
                  noteDeleted), then the soft-delete request goes out.
                  - a second tap while one is in flight does nothing
                    (one request);
                  - 404 / "already gone" counts as success (idempotent);
                  - any other failure puts the post back IN PLACE
                    (noteRestored) and reports it; nothing half-done.
     undo(id)     POST restore; the row goes back to the index it left from
                  (noteRestored). A second tap does nothing.

   `track` is called around every in-flight request so the app can count a
   pending write as busy for the update prompt (shared/update busy port).
   ========================================================= */

export interface DeleteDeps {
  /** The soft-delete request for this post (posts, reels). */
  remove(id: string): Promise<unknown>
  /** POST /posts/{id}/restore. */
  restore(id: string): Promise<unknown>
  /** Optimistic removal from every list (tombstones). */
  noteDeleted(id: string): void
  /** Put the row back where it was (lists that stashed it). */
  noteRestored(id: string): void
  /** The server said 404: the post is already gone, which is what the person asked for. */
  isGone(e: unknown): boolean
  /** Shown after a successful delete; `undo` is idempotent. */
  onDeleted(id: string, undo: () => void): void
  onDeleteFailed(id: string, e: unknown): void
  onRestored(id: string): void
  onRestoreFailed(id: string, e: unknown): void
  /** Called when a request starts; the returned function ends it. */
  track?: () => () => void
}

export type DeleteResult = 'deleted' | 'busy' | 'failed'
export type UndoResult = 'restored' | 'busy' | 'failed'

export interface DeleteFlow {
  delete(id: string): Promise<DeleteResult>
  undo(id: string): Promise<UndoResult>
  /** Requests in flight right now (deletes + undos). */
  pending(): number
}

export function createDeleteFlow(d: DeleteDeps): DeleteFlow {
  const deleting = new Set<string>()
  const restoring = new Set<string>()
  /* Deleted and not yet restored: a late second tap must not send a second request or show a second toast. */
  const gone = new Set<string>()
  const key = (id: string | number) => String(id)

  const flow: DeleteFlow = {
    pending: () => deleting.size + restoring.size,

    async delete(rawId) {
      const id = key(rawId)
      if (deleting.has(id) || restoring.has(id) || gone.has(id)) return 'busy'
      deleting.add(id)
      const end = d.track?.()
      d.noteDeleted(id)
      try {
        try {
          await d.remove(id)
        } catch (e) {
          if (!d.isGone(e)) throw e
        }
      } catch (e) {
        d.noteRestored(id)
        d.onDeleteFailed(id, e)
        return 'failed'
      } finally {
        deleting.delete(id)
        end?.()
      }
      gone.add(id)
      d.onDeleted(id, () => { void flow.undo(id) })
      return 'deleted'
    },

    async undo(rawId) {
      const id = key(rawId)
      if (restoring.has(id) || deleting.has(id)) return 'busy'
      restoring.add(id)
      const end = d.track?.()
      try {
        await d.restore(id)
      } catch (e) {
        /* Still deleted on the server: the lists must not bring it back. */
        d.onRestoreFailed(id, e)
        return 'failed'
      } finally {
        restoring.delete(id)
        end?.()
      }
      gone.delete(id)
      d.noteRestored(id)
      d.onRestored(id)
      return 'restored'
    },
  }
  return flow
}

/** How long the Undo toast stays (BRIEF 4.3: 10 seconds). */
export const UNDO_MS = 10_000
