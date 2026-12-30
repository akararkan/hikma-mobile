/* =========================================================
   Your activity, manage page: the app-wide bulk post delete.

   One flow object for the whole session (like the single delete in
   features/posts/lib/postDelete.ts), so an Undo toast that outlives
   the screen still restores through the same code. The screen
   plugs its messages in with `useBulkPostHandlers` while it is
   mounted; the requests and the other lists' tombstones are fixed.
   ========================================================= */
import { notePostDeleted, notePostRestored } from '@/features/feeds/components/postTombstones'
import { createBulkPostDelete, type BulkPostDeps } from '../lib/manageBulk'
import { activityManage } from '../services/manage'

export type BulkPostHandlers = Pick<BulkPostDeps, 'onDeleted' | 'onDeleteFailed' | 'onUndone' | 'onUndoFailed'>

let handlers: BulkPostHandlers | null = null
/** The screen sets its handlers on mount and clears them on unmount (a later Undo then still restores, silently). */
export function setBulkPostHandlers(h: BulkPostHandlers | null) { handlers = h }

export const bulkPostFlow = createBulkPostDelete({
  remove: ids => activityManage.deletePosts(ids),
  restore: ids => activityManage.restorePosts(ids),
  noteDeleted: notePostDeleted,
  noteRestored: notePostRestored,
  onDeleted: (r, undo) => handlers?.onDeleted(r, undo),
  onDeleteFailed: (e, items) => handlers?.onDeleteFailed(e, items),
  onUndone: r => handlers?.onUndone(r),
  onUndoFailed: e => handlers?.onUndoFailed(e),
})
