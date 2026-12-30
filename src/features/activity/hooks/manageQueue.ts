/* =========================================================
   Your activity, manage page: the deferred-commit queue for
   comments and likes (decision D8).

   A comment delete is physical (it removes its replies and cannot
   be restored) and an unlike re-created later would notify the
   author again, so NOTHING is sent while Undo is possible: the row
   leaves the screen at once, waits 10 s (D4), and the request goes
   out when the window ends, when the screen is left or when the app
   goes to the background. Undo cancels the batch; nothing was ever
   sent. This is the same engine as the older Activity lists
   (lib/removalQueue.ts), with one difference: the pending rows of a
   category go in ONE bulk request, not one request per row.

   A batch left over from a closed app is sent on the next start
   (E7: nothing can be undone after that).
   ========================================================= */
import { on, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents.js'
import { localCache } from '@/shared/storage'
import { createRemovalQueue, type BatchOutcome, type PendingRemoval, type RemovalQueue } from '../lib/removalQueue'
import { COMMENTS_CATEGORY, LIKES_CATEGORY, likeRefFromQueueId } from '../lib/manageBulk'
import { activityManage } from '../services/manage'
import { chunk, type LikeRef, type ManageItem } from '../lib/manageWire'

/** BRIEF D4: 10 seconds, with or without a screen reader. */
export const MANAGE_UNDO_MS = 10_000
const STORE_KEY = 'activity.manage.pending'

async function sendBatch(category: string, rows: PendingRemoval[]): Promise<BatchOutcome> {
  let done = 0
  let skipped = 0
  if (category === COMMENTS_CATEGORY) {
    for (const ids of chunk(rows.map(r => r.id))) {
      const r = await activityManage.deleteComments(ids)
      done += r.done; skipped += r.skipped
    }
  } else if (category === LIKES_CATEGORY) {
    const refs = rows.map(r => likeRefFromQueueId(r.id)).filter((r): r is LikeRef => !!r)
    skipped += rows.length - refs.length
    for (const part of chunk(refs)) {
      const r = await activityManage.removeLikes(part)
      done += r.done; skipped += r.skipped
    }
  }
  return { done, skipped }
}

let queue: RemovalQueue<ManageItem> | null = null

export function manageQueue(): RemovalQueue<ManageItem> {
  if (queue) return queue
  queue = createRemovalQueue<ManageItem>({
    send: () => Promise.reject(new Error('the manage queue sends in batches')),
    sendBatch,
    windowMs: MANAGE_UNDO_MS,
    store: {
      load: () => localCache.get(STORE_KEY),
      save: (items) => localCache.set(STORE_KEY, items),
    },
  })
  return queue
}

/* Sign-out or account switch: the shared cleanup wipes the stored batch; drop the in-memory queue too. */
on(PRIVATE_DATA_CLEARED, () => { queue = null })
