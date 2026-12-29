/* =========================================================
   Delete with Undo, wired to the real world: the api, the toast, the
   tombstones and the update prompt's busy port. The rules live in
   lib/postDeleteFlow.ts (tested with fakes); this file only connects them.

     deletePost(id, { reel })   optimistic removal everywhere, then the soft delete
     restorePost(id)            Undo from the toast, or Restore from Recently deleted

   Toast copy: "Post deleted" + Undo for 10 s; failure "We couldn't delete this. Try again."
   (post stays: the lists get the row back IN PLACE). Not a hook: the Undo toast outlives the screen that raised it.
   ========================================================= */
import i18n from 'i18next'
import { api, codeOf, isNotFound } from '@/shared/api'
import { pushBusy } from '@/shared/update/busyPort'
import { showToast, toast } from '@/shared/ui'
import { notePostDeleted, notePostRestored } from '@/features/feeds/components/postTombstones'
import { createDeleteFlow, UNDO_MS, type DeleteFlow, type DeleteResult } from '../lib/postDeleteFlow'
import { postLang, pt } from '../lib/strings'
import { restoreFailure, type RestoreOutcome } from '../lib/deleted'

const text = (key: Parameters<typeof pt>[1], params?: Record<string, string | number>) => pt(postLang(i18n.language), key, params)

function makeFlow(remove: (id: string) => Promise<unknown>): DeleteFlow {
  return createDeleteFlow({
    remove,
    restore: id => api.posts.restore(id),
    noteDeleted: notePostDeleted,
    noteRestored: notePostRestored,
    isGone: e => isNotFound(e) || codeOf(e) === 'ILLEGAL_ARGUMENT',
    onDeleted: (_id, undo) => showToast(text('post.deleted'), 'ok', { duration: UNDO_MS, action: { label: text('post.undo'), onPress: undo } }),
    onDeleteFailed: () => toast.error(text('post.deleteFailed')),
    onRestored: () => toast.ok(text('post.restored')),
    onRestoreFailed: () => toast.error(text('post.restoreFailed')),
    /* A pending write is "busy" for the update prompt (the same reason as an upload in flight). */
    track: () => pushBusy('upload'),
  })
}

/* Posts and reels have different delete routes (the reel route also clears its pin rows) and share one restore. */
const postFlow = makeFlow(id => api.posts.remove(id))
const reelFlow = makeFlow(id => api.reels.remove(id))

/** Delete a post or reel with Undo. Resolves when the request has finished; the row is gone from every list at once. */
export function deletePost(id: string | number, opts: { reel?: boolean } = {}): Promise<DeleteResult> {
  return (opts.reel ? reelFlow : postFlow).delete(String(id))
}

/** Restore a deleted post (Undo or the Recently deleted list). Lists put the row back where it was. */
export async function restorePost(id: string | number): Promise<RestoreOutcome> {
  try {
    await api.posts.restore(String(id))
    notePostRestored(String(id))
    return 'restored'
  } catch (e) {
    return restoreFailure(e)
  }
}
