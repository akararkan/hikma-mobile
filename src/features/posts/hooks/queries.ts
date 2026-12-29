/* =========================================================
   Posts — query keys and TanStack Query hooks.

   Reads go through `useApiQuery` / `useApiInfinite` and keep the
   field names screens already know (`data / loading / refreshing /
   error / reload`). Offline is expressed by `isOffline(result)`:
   TanStack reports a fetch that is waiting for a connection as
   `fetchStatus === 'paused'`, so a screen can show "You're offline"
   over cached data instead of an endless skeleton.

   Writes use `useApiMutation`. The like and save toggles are
   OPTIMISTIC: `onMutate` cancels in-flight reads, snapshots every
   cached copy of the post (the detail query AND the rows inside any
   cached list page, feed pages included), draws the new counters,
   and hands back a `rollback`; `onError` restores the snapshot and
   `onSettled` invalidates so the server's truth replaces our guess.
   Their `networkMode` is 'offlineFirst': a toggle made offline fails
   fast and rolls back, rather than hanging as a paused mutation the
   user can no longer see. Creating a post is 'online' (paused until
   the connection returns) because the user's text must not be lost.
   ========================================================= */
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import type { Post, PostComment } from '../types'
import {
  withReaction, withSave, createPost, loadSavedPage, type Likeable, type PostDraft, type Saveable,
} from '../services/useCases'

/* ---------- keys ---------- */

export const postKeys = {
  all: ['posts'] as const,
  detail: (id: string) => ['posts', 'detail', id] as const,
  byAuthor: (authorId: string) => ['posts', 'by-author', authorId] as const,
  comments: (postId: string) => ['posts', 'comments', postId] as const,
  replies: (commentId: string) => ['posts', 'replies', commentId] as const,
  saved: (userId: string) => ['posts', 'saved', userId] as const,
  media: (postId: string) => ['posts', 'media', postId] as const,
  shareLink: (postId: string) => ['posts', 'share-link', postId] as const,
  suggestions: () => ['posts', 'suggestions'] as const,
}

/** Where cached copies of a post can live besides `postKeys.detail`. */
const POST_BEARING_ROOTS: QueryKey[] = [['posts'], ['feed'], ['reels']]

/** A fetch parked by the offline manager (no connection yet). */
export function isOffline(result: { query: { fetchStatus: string } }): boolean {
  return result.query.fetchStatus === 'paused'
}

/* ---------- optimistic cache patching ---------- */

type Snapshot = [QueryKey, unknown][]

function patchRow<T extends { id?: string }>(row: T, id: string, fn: (p: any) => any): T {
  return row && typeof row === 'object' && String(row.id) === id ? fn(row) : row
}

/** Apply `fn` to every cached copy of post `id` and return a function that undoes it. */
export function patchPostEverywhere(qc: QueryClient, id: string, fn: (post: any) => any): () => void {
  const snapshot: Snapshot = []
  for (const root of POST_BEARING_ROOTS) {
    for (const [key, data] of qc.getQueriesData<any>({ queryKey: root })) {
      if (!data) continue
      let next = data
      if (Array.isArray(data.pages)) {
        // infinite query: { pages: [{ items }] }
        next = { ...data, pages: data.pages.map((pg: any) => (Array.isArray(pg?.items) ? { ...pg, items: pg.items.map((r: any) => patchRow(r, id, fn)) } : pg)) }
      } else if (Array.isArray(data)) {
        next = data.map((r: any) => patchRow(r, id, fn))
      } else if (data && typeof data === 'object' && String(data.id) === id) {
        next = fn(data)
      }
      if (next !== data) {
        snapshot.push([key, data])
        qc.setQueryData(key, next)
      }
    }
  }
  return () => snapshot.forEach(([key, data]) => qc.setQueryData(key, data))
}

/* ---------- reads ---------- */

export function usePost(id: string | null | undefined) {
  return useApiQuery<Post>(postKeys.detail(String(id)), () => api.posts.get(String(id)), { enabled: !!id })
}

export function usePostsByAuthor(authorId: string | null | undefined, pageSize = 20) {
  return useApiInfinite<Post>(
    postKeys.byAuthor(String(authorId)),
    async (cursor, signal) => {
      const items = await api.posts.byAuthor(String(authorId), { cursor, pageSize, signal })
      return { items, nextCursor: items.length >= pageSize ? items[items.length - 1]?.createdAt ?? null : null }
    },
    { enabled: !!authorId },
  )
}

/** Comments pager: the cursor is the last row's raw `createdAt`. */
export function usePostComments(postId: string | null | undefined, pageSize = 50) {
  return useApiInfinite<PostComment>(
    postKeys.comments(String(postId)),
    async (cursor, signal) => {
      const items = await api.posts.comments(String(postId), { cursor, pageSize, signal })
      return { items, nextCursor: items.length ? items[items.length - 1]?.createdAt ?? null : null }
    },
    { enabled: !!postId },
  )
}

export function useCommentReplies(commentId: string | null | undefined, enabled = true) {
  return useApiQuery<PostComment[]>(
    postKeys.replies(String(commentId)),
    signal => api.posts.replies(String(commentId), { signal }),
    { enabled: !!commentId && enabled },
  )
}

/** The Saved list; its cursor is the last row's `savedAt`. */
export function useSavedPosts(userId: string | null | undefined, pageSize = 24) {
  return useApiInfinite<Post>(
    postKeys.saved(String(userId)),
    (cursor, signal) => loadSavedPage(api.posts, String(userId), { cursor, pageSize, signal }),
    { enabled: !!userId },
  )
}

export function usePostMedia(postId: string | null | undefined) {
  return useApiQuery(postKeys.media(String(postId)), () => api.posts.media.list(String(postId)), { enabled: !!postId })
}

export function useSuggestions(limit = 20) {
  return useApiQuery(postKeys.suggestions(), signal => api.posts.suggestionsDetailed({ limit, signal }))
}

/* ---------- writes ---------- */

interface ToggleContext { rollback: () => void }

/**
 * Like / unlike with optimistic counters. `run(post)` resolves to the
 * reconciled `liked` flag; on failure the previous counters come back and
 * `errorMessage` carries the server's own sentence (429 included).
 */
export function useToggleReaction() {
  const qc = useQueryClient()
  return useApiMutation<Likeable & { id: string }, boolean>(
    async post => {
      /* Idempotent set, not flip — see useEngagement. */
      const res: any = post.liked ? await api.feed.unlike(String(post.id)) : await api.feed.like(String(post.id))
      return !!res?.reacted
    },
    {
      networkMode: 'offlineFirst',
      onMutate: async (post): Promise<ToggleContext> => {
        await qc.cancelQueries({ queryKey: postKeys.all })
        return { rollback: patchPostEverywhere(qc, String(post.id), p => withReaction(p, !post.liked)) }
      },
      onError: (_e, _post, ctx) => (ctx as ToggleContext | undefined)?.rollback(),
      onSettled: (_d, _e, post) => { void qc.invalidateQueries({ queryKey: postKeys.detail(String(post.id)) }) },
    },
  )
}

/** Save / unsave with optimistic counters and the same rollback contract. */
export function useToggleSave() {
  const qc = useQueryClient()
  return useApiMutation<Saveable & { id: string; collection?: string | null }, boolean>(
    async post => {
      const res = await api.posts.toggleSave(String(post.id), post.collection ?? undefined)
      return !!res?.saved
    },
    {
      networkMode: 'offlineFirst',
      onMutate: async (post): Promise<ToggleContext> => {
        await qc.cancelQueries({ queryKey: postKeys.all })
        return { rollback: patchPostEverywhere(qc, String(post.id), p => withSave(p, !post.saved, post.collection ?? null)) }
      },
      onError: (_e, _post, ctx) => (ctx as ToggleContext | undefined)?.rollback(),
      onSettled: (_d, _e, post) => {
        void qc.invalidateQueries({ queryKey: postKeys.detail(String(post.id)) })
        void qc.invalidateQueries({ queryKey: ['posts', 'saved'] })
      },
    },
  )
}

/** Publish a draft; paused (not failed) while offline, so the text is never lost. */
export function useCreatePost() {
  return useApiMutation<PostDraft, Post>(
    draft => createPost(api.posts, draft),
    { networkMode: 'online', invalidate: [['posts', 'by-author'], ['feed']] },
  )
}

export function useAddComment(postId: string) {
  return useApiMutation<string, PostComment>(
    text => api.posts.addComment(postId, { text: text.trim() }),
    { invalidate: [postKeys.comments(postId), postKeys.detail(postId)] },
  )
}

export function useDeletePost() {
  return useApiMutation<string, void>(
    id => api.posts.remove(id),
    { invalidate: [['posts'], ['feed']] },
  )
}
