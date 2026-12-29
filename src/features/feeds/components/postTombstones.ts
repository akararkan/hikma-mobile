/* =========================================================
   postTombstones — "this post is gone", broadcast to every
   list still holding it.

   A post is deleted from ONE screen and lives in several. Delete
   from the detail screen and the feed that pushed you there still
   renders the row; so does the profile grid behind it, the saved
   collection, the liked grid, the reel pager. Each of those is an
   independent usePaged / useAsync window with its own copy, and
   the 204 reaches none of them — `onDeleted` only ever reaches the
   screen the sheet was opened on.

   This is the other half of that callback: the deleting screen
   still drops its own row through `onDeleted` (it often has
   counters to settle at the same time), and every OTHER mounted
   list learns through here.

   NOT the one-slot handoff feedInbox does for creates and edits.
   A tombstone has many readers, not one, and it must survive being
   read — a list that mounts AFTER the delete (navigating back to a
   profile) has to learn about it too, which is why the hook drains
   the whole set on mount rather than taking a value once.
   ========================================================= */
import React from 'react'

/* Session-scoped and small: only ids the user actually saw deleted
   land here. The cap is a backstop against a session that deletes
   for an hour, and evicting is safe — the server stops returning a
   deleted post on the next fetch, so the tombstone only ever has to
   outlive the state already in memory. */
const CAP = 300

const dead = new Set<string>()
const listeners = new Set<(id: string) => void>()

/** Called by the delete paths (usePostDelete) the moment the person confirms — OPTIMISTIC since the post-actions
 *  brief (2026-12-30): the post leaves every list at once, and `notePostRestored` below puts it back (Undo, or a
 *  failed request). */
export function notePostDeleted(id: string | number | null | undefined) {
  if (id == null) return
  const key = String(id)
  if (dead.has(key)) return
  dead.add(key)
  if (dead.size > CAP) dead.delete(dead.values().next().value as string)
  for (const fn of [...listeners]) {
    try { fn(key) } catch { /* one broken list must not starve the rest */ }
  }
}

const restoreListeners = new Set<(id: string) => void>()

/** Undo (or a failed delete request): the post is live again. Every list that removed it puts the row back where it
 *  was; a list that mounts later simply fetches it. Idempotent. */
export function notePostRestored(id: string | number | null | undefined) {
  if (id == null) return
  const key = String(id)
  dead.delete(key)
  for (const fn of [...restoreListeners]) {
    try { fn(key) } catch { /* one broken list must not starve the rest */ }
  }
}

export function subscribeToPostRestores(fn: (id: string) => void): () => void {
  restoreListeners.add(fn)
  return () => { restoreListeners.delete(fn) }
}

/** Has this post been deleted during this session? For renderers that
 *  filter rather than drop. */
export function isPostDeleted(id: string | number | null | undefined): boolean {
  return id != null && dead.has(String(id))
}

export function subscribeToPostDeletes(fn: (id: string) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/**
 * Keep one list free of deleted posts.
 *
 * `drop` is the list's own single-row removal — `usePaged`'s `remove`, or
 * whatever a hand-rolled list uses. It must be identity-stable (usePaged's is
 * `useCallback`-stable with no deps); an unstable one re-runs the drain every
 * render, which is idempotent but wasteful.
 *
 * The drain on mount is the important half: a list that was unmounted when the
 * delete happened — the profile you navigate back to, a saved collection
 * opened afterwards — never saw the event and would otherwise render the row
 * from its own cached page.
 */
export function usePostTombstones(drop: (id: string) => void, restore?: (id: string) => void) {
  React.useEffect(() => {
    for (const id of dead) drop(id)
    const offDelete = subscribeToPostDeletes(drop)
    const offRestore = restore ? subscribeToPostRestores(restore) : null
    return () => { offDelete(); offRestore?.() }
  }, [drop, restore])
}

/* =========================================================
   Post EDITS — the same broadcast for "this post changed"
   (2026-12-26).

   The edit screen used to hand its result to ONE reader through
   feedInbox's one-slot hand-off, so whichever screen read it first
   (often the post page, even for a different post) consumed it and
   Home, the profile and Saved kept the old text until a refresh.
   Now the edit is noted here and every mounted list patches the
   fields an edit can change; a list that mounts later drains the
   map like the tombstones above.
   ========================================================= */

/** The fields a post edit can change (text, audience, place, status after re-moderation, layout, tags, mentions,
 *  comments on/off, the photos left after "remove one") — plus `editedAt` and `version` (the "Edited" label and the next
 *  edit's `If-Match`: a stale version in a list row would give a false 409) and the comment count, which the full-screen
 *  reel comments route reports back to the pager underneath it. */
const EDIT_FIELDS = ['body', 'visibility', 'status', 'location', 'layout', 'comments', 'editedAt', 'version', 'tags', 'mentions', 'commentsOff', 'media', 'canEdit'] as const
export type PostEdit = { id: string } & Partial<Record<(typeof EDIT_FIELDS)[number], unknown>>

const edits = new Map<string, PostEdit>()
const editListeners = new Set<(edit: PostEdit) => void>()

/** Called after the server confirmed an edit, with the post it returned. */
export function notePostEdited(post: ({ id: string | number } & Record<string, any>) | null | undefined) {
  if (!post || post.id == null) return
  const edit: PostEdit = { id: String(post.id) }
  for (const k of EDIT_FIELDS) if (k in post && post[k] !== undefined) edit[k] = post[k]
  edits.delete(edit.id)
  edits.set(edit.id, edit)
  if (edits.size > CAP) edits.delete(edits.keys().next().value as string)
  for (const fn of [...editListeners]) {
    try { fn(edit) } catch { /* one broken list must not starve the rest */ }
  }
}

/** The fields of an edit, ready to spread over a row. */
export function editPatch(edit: PostEdit): Record<string, unknown> {
  const { id: _id, ...fields } = edit
  return fields
}

/**
 * Keep one list's copies of edited posts current. `patch` is the list's own row update (usePaged's `patch`), which
 * must ignore ids it does not hold; identity-stable, like `drop` above.
 */
export function usePostEdits(patch: (id: string, fn: (row: any) => any) => void) {
  /* Each edit is applied to this list once: a `patch` whose identity changes per render (or that always sets state)
     would otherwise re-drain on every render and loop. */
  const applied = React.useRef(new WeakSet<PostEdit>())
  React.useEffect(() => {
    const apply = (edit: PostEdit) => {
      if (applied.current.has(edit)) return
      applied.current.add(edit)
      patch(edit.id, row => (row ? { ...row, ...editPatch(edit) } : row))
    }
    for (const edit of edits.values()) apply(edit)
    editListeners.add(apply)
    return () => { editListeners.delete(apply) }
  }, [patch])
}
