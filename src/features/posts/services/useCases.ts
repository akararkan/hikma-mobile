/* =========================================================
   Posts — use cases.

   Plain, React-free functions; the FIRST parameter is the gateway
   contract, so each one runs against the HTTP driver, the in-memory
   mock or a test double. They distil logic that used to live inside
   screens and hooks:

     · optimistic reaction / save counters with reconcile-from-server
       (components/useEngagement.ts);
     · building the create-post request from a composer draft
       (screens/ComposeScreen.tsx);
     · comment paging by the last row's raw `createdAt`, de-duplicated
       (screens/PostIdScreen.tsx);
     · the Saved list's `savedAt` cursor (screens/SavedScreen.tsx).

   None of them touches UI (no toasts, haptics, navigation): they
   return values or throw the gateway's `ApiError`, and the caller
   decides how to show it.
   ========================================================= */
import type {
  CommentDraft, Post, PostComment, PostsGateway, PostType, PostVisibility, ReactionToggleResult, SaveToggleResult,
} from '../types'

/* ---------- optimistic counters ---------- */

export interface Likeable {
  liked?: boolean
  likes?: number
  /** LIKE | LOVE | INSIGHT | SUPPORT while `liked`. */
  myReaction?: string | null
}

export interface Saveable {
  saved?: boolean
  saves?: number
  savedCollectionName?: string | null
}

const bump = (n: number | undefined, by: number) => Math.max(0, (n || 0) + by)

/** The post as the viewer expects it to look right after tapping like. Pure. */
export function withReaction<T extends Likeable>(post: T, liked: boolean, type: string = 'LIKE'): T {
  if (!!post.liked === liked && (!liked || post.myReaction === type)) return post
  const delta = !!post.liked === liked ? 0 : liked ? 1 : -1
  return { ...post, liked, myReaction: liked ? type : null, likes: bump(post.likes, delta) }
}

/** The post as it should look right after tapping save. Pure. */
export function withSave<T extends Saveable>(post: T, saved: boolean, collection: string | null = null): T {
  if (!!post.saved === saved) return post
  return {
    ...post,
    saved,
    saves: bump(post.saves, saved ? 1 : -1),
    savedCollectionName: saved ? collection : null,
  }
}

export interface ToggleOutcome<T> {
  /** What was drawn immediately (apply this first). */
  optimistic: T
  /** The state after the server answered — the authority; apply it when it differs. */
  settled: T
}

/**
 * Toggle the viewer's reaction. The endpoint is a TOGGLE that answers with the
 * resulting state, so the answer — never our guess — decides the final flag and
 * the counter is corrected to agree. Throws the gateway error (rate limit,
 * not found, …); the caller rolls back to the `post` it passed in.
 */
export async function toggleReaction<T extends Likeable & { id: string }>(
  gw: Pick<PostsGateway, 'toggleReaction'>, post: T,
): Promise<ToggleOutcome<T>> {
  const optimistic = withReaction(post, !post.liked)
  const res: ReactionToggleResult = await gw.toggleReaction(String(post.id))
  const settled = withReaction(optimistic, !!res?.liked)
  return { optimistic, settled }
}

/** Toggle save (optionally into a named collection); same contract as `toggleReaction`. */
export async function toggleSave<T extends Saveable & { id: string }>(
  gw: Pick<PostsGateway, 'toggleSave'>, post: T, collection?: string | null,
): Promise<ToggleOutcome<T>> {
  const optimistic = withSave(post, !post.saved, collection ?? null)
  const res: SaveToggleResult = await gw.toggleSave(String(post.id), collection ?? undefined)
  const settled = withSave(optimistic, !!res?.saved, collection ?? null)
  return { optimistic, settled }
}

/* ---------- creating a post ---------- */

export interface UploadFile { uri: string; name?: string; type?: string; kind?: 'IMAGE' | 'VIDEO' | 'AUDIO' | string }

export interface PostDraft {
  text: string
  visibility?: PostVisibility
  isVoice?: boolean
  /** Set when quoting an existing post (a REPOST). */
  sharedPostId?: string | null
  locationName?: string
  locationCoords?: { lat: number; lng: number } | null
  soundId?: string | null
  files?: UploadFile[]
}

/** TEXT | EMBEDDED | VOICE_POST | REPOST — the rule the composer uses. */
export function postTypeOf(draft: Pick<PostDraft, 'isVoice' | 'sharedPostId' | 'files'>): PostType {
  if (draft.sharedPostId) return 'REPOST'
  if (draft.isVoice) return 'VOICE_POST'
  return draft.files?.length ? 'EMBEDDED' : 'TEXT'
}

/** Can this draft be posted at all? A post needs words, media or a post to quote. */
export function canPublish(draft: PostDraft): boolean {
  return !!(draft.text.trim() || draft.files?.length || draft.sharedPostId)
}

/** The multipart body the server expects. Location coordinates ride only with a named place. */
export function buildPostForm(draft: PostDraft): FormData {
  const fd = new FormData()
  const place = (draft.locationName || '').trim()
  fd.append('postType', postTypeOf(draft))
  fd.append('visibility', draft.visibility || 'PUBLIC')
  fd.append('textContent', draft.text)
  if (place) fd.append('locationName', place)
  if (place && draft.locationCoords) {
    fd.append('locationLat', String(draft.locationCoords.lat))
    fd.append('locationLng', String(draft.locationCoords.lng))
  }
  if (draft.sharedPostId) fd.append('sharedPostId', String(draft.sharedPostId))
  if (draft.soundId) fd.append('soundId', String(draft.soundId))
  for (const f of draft.files || []) fd.append('files[]', f as unknown as Blob)
  return fd
}

export interface CreatePostOptions {
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  headers?: Record<string, string>
}

/**
 * Publish a draft. A 200 whose `status` is PENDING_REVIEW is NOT a failure —
 * the caller inserts the post and shows its "Checking…" badge. Throws when the
 * draft is empty or the gateway rejects it (including AbortError on cancel).
 */
export async function createPost(gw: Pick<PostsGateway, 'createMultipart'>, draft: PostDraft, opts: CreatePostOptions = {}): Promise<Post> {
  if (!canPublish(draft)) throw new Error('Write something, attach media or pick a post to share.')
  return gw.createMultipart(buildPostForm(draft), opts)
}

/* ---------- comments ---------- */

export interface CommentsPage {
  /** Existing rows followed by the newly fetched ones, no duplicates. */
  items: PostComment[]
  /** Raw `createdAt` of the last row — echo it back for the next page. */
  cursor: string | null
  /** Nothing more to fetch. */
  done: boolean
}

/** Load (or continue) a post's comments. Pass the previous page's `items` and `cursor` to append. */
export async function loadComments(
  gw: Pick<PostsGateway, 'comments'>,
  postId: string,
  { cursor = null, existing = [], pageSize = 50, signal }: { cursor?: string | null; existing?: PostComment[]; pageSize?: number; signal?: AbortSignal } = {},
): Promise<CommentsPage> {
  const rows = await gw.comments(postId, { cursor, pageSize, signal })
  const seen = new Set(existing.map(r => r.id))
  const next = rows[rows.length - 1]?.createdAt ?? null
  return {
    items: [...existing, ...rows.filter(r => !seen.has(r.id))],
    cursor: next,
    done: !rows.length || !next,
  }
}

/** Post a comment. Blank text is refused client-side so no request is wasted. */
export async function postComment(gw: Pick<PostsGateway, 'addComment'>, postId: string, draft: CommentDraft): Promise<PostComment> {
  const text = draft.text.trim()
  if (!text) throw new Error('A comment cannot be empty.')
  return gw.addComment(postId, { ...draft, text })
}

/* ---------- saved list ---------- */

export interface SavedPage {
  items: Post[]
  /** The wire cursor is the last row's `savedAt`, NOT its `createdAt`. */
  nextCursor: string | null
}

export async function loadSavedPage(
  gw: Pick<PostsGateway, 'savedPosts'>, userId: string,
  { cursor = null, pageSize = 24, signal }: { cursor?: string | null; pageSize?: number; signal?: AbortSignal } = {},
): Promise<SavedPage> {
  const items = await gw.savedPosts(userId, { cursor, pageSize, signal })
  return { items, nextCursor: items.length ? items[items.length - 1].savedAt ?? null : null }
}
