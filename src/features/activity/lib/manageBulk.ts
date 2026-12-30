/* =========================================================
   Your activity, manage page: what each action says and does.

   Pure (no '@/' imports; node --test, npm run test:activitymanage):

     menuPlan        the row "…" menu per tab, exactly BRIEF 4.2
     openTarget      where a row opens
     confirmPlan     the confirm sheet: count + the notes that apply
     resultMessage   "3 deleted" / "2 done, 1 skipped" (BRIEF 4.3 step 5)
     queue ids       how a comment or a like travels through the
                     deferred-commit queue (and a closed app's leftovers)
     createBulkPostDelete   server-first bulk delete with Undo (restore)

   The server decides every rule (owner check, soft delete, moderation
   lock). Nothing here copies them: a refused id is `skipped` and said so.
   ========================================================= */
import { mt, mtn, type ManageKey } from './manageStrings.ts'
import type { ActivityLang } from './strings.ts'
import {
  likeRefOf, rowKey, type BulkResult, type LikeKind, type LikeRef, type ManageItem, type ManageTab,
} from './manageWire.ts'

/* ── row menu (BRIEF 4.2) ──────────────────────────────────────────── */

export type MenuAction = 'open' | 'openPost' | 'edit' | 'delete' | 'changeAudience' | 'unlike' | 'remove'

/** The "…" menu, in the brief's order. Unavailable rows have one action: Remove. */
export function menuPlan(tab: ManageTab, item: ManageItem): MenuAction[] {
  if (!item.available) return ['remove']
  if (tab === 'posts') {
    const out: MenuAction[] = ['open']
    if (item.kind !== 'story' && item.canEdit) out.push('edit')
    if (item.reviewState !== 'removed' && item.canDelete !== false) out.push('delete')
    if (item.kind !== 'story' && item.canChangeAudience) out.push('changeAudience')
    return out
  }
  if (tab === 'comments') {
    const out: MenuAction[] = ['openPost']
    if (item.canEdit) out.push('edit')
    if (item.reviewState !== 'removed' && item.canDelete !== false) out.push('delete')
    return out
  }
  return ['open', 'unlike']
}

/* ── where a row opens ─────────────────────────────────────────────── */

export type OpenTarget = { path: string } | null

/** Row tap and "Open" / "Open post". A post opens in the viewer, a reel in the reel viewer, a story in my own stories;
 *  a comment opens its thread (the post and my comment); a liked comment opens its post. */
export function openTarget(tab: ManageTab, item: ManageItem, mode: 'row' | 'post' = 'row'): OpenTarget {
  if (!item.available) return null
  const enc = encodeURIComponent
  if (tab === 'posts') {
    if (item.kind === 'story') return { path: '/story/mine' }
    return { path: item.kind === 'reel' ? `/reels/${enc(item.id)}` : `/posts/${enc(item.id)}` }
  }
  /* A liked post or reel IS the thing to open (its id is the row id). */
  if (tab === 'likes' && item.kind !== 'comment') {
    return { path: item.kind === 'reel' ? `/reels/${enc(item.id)}` : `/posts/${enc(item.id)}` }
  }
  /* A comment (mine, or one I liked) is opened through the post it is on. */
  const post = item.content
  const postId = item.comment?.postId ?? post?.id
  if (!postId) return null
  if (tab === 'comments' && mode === 'row') {
    const root = item.comment?.parentId ?? item.comment?.id ?? item.id
    return { path: `/post/${enc(postId)}/comment/${enc(root)}` }
  }
  return { path: post?.kind === 'reel' ? `/reels/${enc(postId)}` : `/posts/${enc(postId)}` }
}

/* ── the confirm sheet ─────────────────────────────────────────────── */

export interface ConfirmPlan {
  title: string
  message: string
  confirmLabel: string
}

const kinds = (items: readonly ManageItem[]) => ({
  stories: items.filter(i => i.kind === 'story').length,
  posts: items.filter(i => i.kind === 'post' || i.kind === 'reel').length,
  topLevel: items.filter(i => i.kind === 'comment').length,
})

/** "Delete 3 comments?" + the notes that are TRUE for this selection (no note about Undo for stories, no "replies"
 *  note when only replies are picked). Posts: "They move to Recently deleted for 30 days." (BRIEF 4.3 step 3). */
export function confirmPlan(lang: ActivityLang, tab: ManageTab, items: readonly ManageItem[]): ConfirmPlan {
  const n = items.length
  const k = kinds(items)
  const notes: string[] = []
  let title: string
  let confirmKey: ManageKey = 'manage.action.delete'
  if (tab === 'posts') {
    const onlyOneStory = n === 1 && k.stories === 1
    title = onlyOneStory ? mt(lang, 'manage.confirm.deleteStory') : mtn(lang, 'manage.confirm.deleteItems', n)
    if (k.posts && !k.stories) notes.push(mtn(lang, 'manage.confirm.postsRecoverable', k.posts))
    else if (k.posts && k.stories) notes.push(mt(lang, 'manage.confirm.postsAndReels'), mt(lang, 'manage.confirm.storiesAlso'))
    else if (k.stories) notes.push(mt(lang, 'manage.confirm.storiesFinal'))
  } else if (tab === 'comments') {
    title = mtn(lang, 'manage.confirm.deleteComments', n)
    if (k.topLevel) notes.push(mtn(lang, 'manage.confirm.repliesGo', k.topLevel))
  } else {
    title = mtn(lang, 'manage.confirm.unlikeItems', n)
    confirmKey = 'manage.action.unlike'
  }
  return { title, message: notes.join('\n'), confirmLabel: mt(lang, confirmKey) }
}

/* ── messages ──────────────────────────────────────────────────────── */

export type Verb = 'deleted' | 'unliked' | 'removed'

export const verbFor = (tab: ManageTab): Verb => (tab === 'likes' ? 'unliked' : 'deleted')

/** The toast after an action. Nothing half-done is hidden: any skipped id turns "3 deleted" into "2 done, 1 skipped". */
export function resultMessage(lang: ActivityLang, verb: Verb, r: { done: number; skipped: number }): { text: string; partial: boolean } {
  if (r.skipped > 0) return { text: mt(lang, 'manage.toast.doneSkipped', { done: r.done, skipped: r.skipped }), partial: true }
  const key = verb === 'unliked' ? 'manage.toast.unliked' : verb === 'removed' ? 'manage.toast.removed' : 'manage.toast.deleted'
  return { text: mtn(lang, key, r.done), partial: false }
}

/** The line on the Undo toast while rows wait in the queue (counts the whole pending batch, whatever the kinds). */
export function pendingMessage(lang: ActivityLang, pending: readonly { category: string }[]): string {
  const likes = pending.filter(p => p.category === LIKES_CATEGORY).length
  const comments = pending.filter(p => p.category === COMMENTS_CATEGORY).length
  const verb: Verb = likes && !comments ? 'unliked' : comments && !likes ? 'deleted' : 'removed'
  return resultMessage(lang, verb, { done: pending.length, skipped: 0 }).text
}

/** After Undo of a bulk post delete: "3 restored", "2 restored, 1 couldn't be restored", or "can't be undone" (E8). */
export function undoMessage(lang: ActivityLang, r: { done: number; skipped: number }): { text: string; tone: 'ok' | 'warn' } {
  if (r.done === 0 && r.skipped > 0) return { text: mt(lang, 'manage.toast.cannotUndo'), tone: 'warn' }
  if (r.skipped > 0) return { text: mt(lang, 'manage.toast.restoreSkipped', { done: r.done, skipped: r.skipped }), tone: 'warn' }
  return { text: mtn(lang, 'manage.toast.restored', r.done), tone: 'ok' }
}

/* ── the deferred-commit queue: comments and likes ─────────────────── */

export const COMMENTS_CATEGORY = 'manage.comments'
export const LIKES_CATEGORY = 'manage.likes'

/** What goes into the queue as the row's id. A comment is its own id; a like carries kind and original time, so a
 *  batch resumed after the app was closed still sends the same request (`likes/remove` finds the like by that time). */
export function queueIdOf(item: ManageItem): string {
  if (item.tab === 'likes') {
    const ref = likeRefOf(item)
    return `${ref.kind}|${ref.id}|${Number.isFinite(item.at) ? item.at : ''}`
  }
  return item.id
}
export const queueCategoryOf = (tab: ManageTab): string => (tab === 'likes' ? LIKES_CATEGORY : COMMENTS_CATEGORY)

export function likeRefFromQueueId(qid: string): LikeRef | null {
  const [kind, id, at] = qid.split('|')
  if (!id || (kind !== 'post' && kind !== 'reel' && kind !== 'comment')) return null
  const t = Number(at)
  return { id, kind: kind as LikeKind, ...(at && Number.isFinite(t) ? { likedAt: new Date(t).toISOString() } : {}) }
}

/** The tombstone set of a tab, as row keys: a late page can never bring back a row that is waiting to be sent. */
export function tombstoneKeys(tab: ManageTab, tombs: ReadonlySet<string>, items: readonly ManageItem[]): Set<string> {
  const prefix = `${queueCategoryOf(tab)}:`
  const wanted = new Set<string>()
  for (const t of tombs) if (t.startsWith(prefix)) wanted.add(t.slice(prefix.length))
  const out = new Set<string>()
  if (!wanted.size) return out
  for (const i of items) if (i.tab === tab && wanted.has(queueIdOf(i))) out.add(i.key)
  return out
}

/* ── bulk post delete with Undo (server-first) ─────────────────────── */

export interface BulkPostDeps {
  /** POST manage/posts/delete. */
  remove(ids: string[]): Promise<BulkResult>
  /** POST manage/posts/restore. */
  restore(ids: string[]): Promise<BulkResult>
  /** Optimistic removal from every other list (feed, profile grid…); only posts and reels, not stories. */
  noteDeleted(id: string): void
  noteRestored(id: string): void
  onDeleted(result: BulkResult, undo: () => void): void
  onDeleteFailed(e: unknown, items: readonly ManageItem[]): void
  onUndone(result: BulkResult): void
  onUndoFailed(e: unknown): void
}

export interface BulkPostFlow {
  /** Resolves when the delete request has finished. `onDeleted` carries this delete's own `undo`. */
  delete(items: readonly ManageItem[]): Promise<'deleted' | 'failed' | 'busy'>
  /** Requests in flight (deletes and undos). */
  pending(): number
}

/** The rows leave at once (the caller does that); one request deletes them; Undo is one restore of exactly the ids the
 *  server said can come back FOR THAT DELETE. A skipped id is reported, never hidden, and put back in the other lists. */
export function createBulkPostDelete(d: BulkPostDeps): BulkPostFlow {
  const inFlight = new Set<string>()
  let requests = 0
  return {
    pending: () => requests,
    async delete(items) {
      const ids = [...new Set(items.map(i => i.id))]
      if (!ids.length || ids.some(id => inFlight.has(id))) return 'busy'
      for (const id of ids) inFlight.add(id)
      requests++
      const postIds = items.filter(i => i.kind !== 'story').map(i => i.id)
      for (const id of postIds) d.noteDeleted(id)
      try {
        const result = await d.remove(ids)
        const done = new Set(result.doneIds)
        /* A post the server skipped is still there: the other lists get it back. */
        for (const id of postIds) if (!done.has(id)) d.noteRestored(id)
        const back = result.restorableIds
        let used = false
        d.onDeleted(result, () => {
          if (used || !back.length) return
          used = true
          requests++
          d.restore(back).then(r => {
            for (const id of r.doneIds.length ? r.doneIds : back) d.noteRestored(id)
            d.onUndone(r)
          }).catch(e => d.onUndoFailed(e)).finally(() => { requests-- })
        })
        return 'deleted'
      } catch (e) {
        for (const id of postIds) d.noteRestored(id)
        d.onDeleteFailed(e, items)
        return 'failed'
      } finally {
        requests--
        for (const id of ids) inFlight.delete(id)
      }
    },
  }
}

export { rowKey }
