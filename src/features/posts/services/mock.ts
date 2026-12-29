/* =========================================================
   Posts — in-memory mock adapter (`posts`).

   Implements `PostsGateway` against the seeded world in
   ./mockWorld. State lives in the closure, so every call yields an
   isolated world; pass a shared `PostsWorld` to let the feeds and
   reels mocks see the same posts. Async like the real thing, writes
   mutate state, failures throw `ApiError` with the backend's codes
   (POST_NOT_FOUND 404, FORBIDDEN 403, VALIDATION_FAILED 400,
   RATE_LIMITED 429). No network, no src/mocks, no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import type {
  Post, PostComment, PostMediaGateway, PostMediaRow, PostSuggestion, PostsGateway, RawPostSuggestion,
} from '../types'
import {
  apiError, authorOf, clone, createPostsWorld, formField, formFiles, mediaFromFiles, mixedStream,
  pageByCreatedAt, pageByOffset, type PostsWorld,
} from './mockWorld'

export function createPostsGateway(world: PostsWorld = createPostsWorld()): PostsGateway {
  const { posts, comments, replies, commentPost, saved, shares, media } = world
  const me = () => world.meId

  const needComment = (id: string): { row: PostComment; list: PostComment[]; postId: string } => {
    const postId = commentPost.get(String(id))
    if (!postId) throw apiError(404, 'COMMENT_NOT_FOUND', 'That comment is no longer available.')
    for (const list of [comments.get(postId) || [], ...[...replies.values()]]) {
      const row = list.find(c => c.id === String(id))
      if (row) return { row, list, postId }
    }
    throw apiError(404, 'COMMENT_NOT_FOUND', 'That comment is no longer available.')
  }

  const requireText = (text: unknown, what: string) => {
    if (!String(text ?? '').trim()) throw apiError(400, 'VALIDATION_FAILED', `${what} cannot be empty.`, { details: { field: 'text' } })
  }

  const canEdit = (p: Post) => {
    if (p.author !== me()) throw apiError(403, 'FORBIDDEN', 'Only the author can change this post.')
  }

  const mediaApi: PostMediaGateway = {
    async list(postId) {
      world.needPost(postId)
      return clone([...(media.get(postId) || [])].sort((a, b) => a.sortOrder - b.sortOrder))
    },
    async add(postId, row = {}) {
      const p = world.needPost(postId)
      canEdit(p)
      const list = media.get(postId) || []
      const next: PostMediaRow = {
        postId, mediaId: world.nextId('m'), sortOrder: row.sortOrder ?? list.length, mediaType: row.mediaType || 'IMAGE',
        url: row.url || '', thumbnailUrl: row.thumbnailUrl ?? null, s3Key: row.s3Key ?? null,
        durationSeconds: row.durationSeconds ?? null, fileSizeBytes: row.fileSizeBytes ?? null,
        mimeType: row.mimeType ?? null, altText: row.altText ?? null,
      }
      media.set(postId, [...list, next])
      return clone(next)
    },
    async replaceAll(postId, rows = []) {
      const p = world.needPost(postId)
      canEdit(p)
      // sortOrder is reassigned from array index, exactly like the server.
      const next = rows.map((r, i) => ({ ...r, postId, sortOrder: i, mediaId: r.mediaId || world.nextId('m') }))
      media.set(postId, next)
      return clone(next)
    },
    async remove(postId, mediaId, sortOrder) {
      world.needPost(postId)
      if (sortOrder == null) throw apiError(400, 'MISSING_PARAMETER', 'sortOrder is required.')
      media.set(postId, (media.get(postId) || []).filter(r => !(r.mediaId === mediaId && r.sortOrder === sortOrder)))
    },
  }

  const insertPost = (p: Post): Post => {
    posts.set(p.id, p)
    return clone(p)
  }

  const newPost = (f: {
    postType?: string; visibility?: string; text?: string; location?: string | null; sharedPostId?: string | null
    media?: Post['media']; soundId?: string | null
  }): Post => {
    const text = (f.text || '').trim()
    if (!text && !f.media?.length && !f.sharedPostId) {
      throw apiError(400, 'VALIDATION_FAILED', 'A post needs some text, media or a post to share.', { details: { field: 'textContent' } })
    }
    if (f.sharedPostId) world.needPost(f.sharedPostId)
    const createdAt = world.iso(world.tick())
    const author = authorOf(me())
    const snd = f.soundId ? world.sounds.get(f.soundId) : null
    const type = f.postType || (f.sharedPostId ? 'REPOST' : f.media?.length ? 'EMBEDDED' : 'TEXT')
    return {
      id: world.nextId('p'), author: author.id, _author: author, type, visibility: f.visibility || 'PUBLIC', status: 'PUBLISHED',
      time: '0s', body: text, location: f.location || null, media: f.media || [], videoUrl: null, videoHlsUrl: null,
      audioUrl: null, soundUrl: snd ? snd.audioUrl : null, soundName: snd ? snd.title : '', overlayUrl: null, voiceoverUrl: null,
      sharedPostId: f.sharedPostId || null, likes: 0, comments: 0, shares: 0, views: 0, saves: 0, liked: false, saved: false,
      createdAt, savedAt: null, savedCollectionName: null, commentPreview: [], kind: 'POST', source: 'SELF', rankScore: null, myReaction: null,
    }
  }

  const newComment = (parent: string | null, text: string, mediaUrl: string | null, mediaType: string | null): PostComment => {
    requireText(text, 'A comment')
    const createdAt = world.iso(world.tick())
    const a = authorOf(me())
    return {
      id: world.nextId('c'), author: a.id, _author: a, body: text.trim(), time: '0s', likes: 0, liked: false, replyCount: 0,
      parentCommentId: parent, replyToCommentId: null, replyToUserId: null, _replyToHandle: null, edited: false,
      mediaUrl, mediaType, mediaThumbnailUrl: null, createdAt,
    }
  }

  const doShare = (id: string, caption?: string | null) => {
    const p = world.needPost(id)
    const row = {
      postId: p.id, createdAt: world.iso(world.tick()), shareId: world.nextId('sh'), sharerId: me(), caption: caption || null,
    }
    shares.set(p.id, [row, ...(shares.get(p.id) || [])])
    p.shares += 1
    return clone(row)
  }

  const suggestionRows = (): PostSuggestion[] =>
    world.suggestionSeeds
      .filter(s => !world.dismissedSuggestions.has(s.candidateId))
      .map(s => {
        const a = authorOf(s.candidateId)
        return {
          id: a.id, candidateId: a.id, _author: a, full: a.full, handle: a.handle, initials: a.initials, avc: a.avc,
          profileImage: a.profileImage, verified: a.verified, role: a.role, score: s.score, reason: s.reason,
          reasons: s.reason.split('·').map(x => x.trim()).filter(Boolean), computedAt: world.iso(world.now()),
          time: '0s', isFollowing: false,
        }
      })

  /* Recently deleted: soft-deleted posts wait here (the real server keeps them 30 days). */
  const trash = new Map<string, { post: Post; comments: PostComment[] | undefined; saved: any; deletedAt: string }>()
  const gateway: PostsGateway = {
    /* ---- home feed ---- */
    async feed({ cursor, limit, pageSize = 20 } = {}) {
      const rows = mixedStream(world)
      return clone(pageByCreatedAt(rows, cursor, limit || pageSize))
    },
    async home({ cursor, pageSize = 20, ranked } = {}) {
      const { items, nextCursor } = pageByOffset(mixedStream(world), cursor, pageSize)
      return clone({ items, nextCursor, ranked: ranked !== false })
    },
    async byAuthor(authorId, { cursor, pageSize = 20 } = {}) {
      const rows = mixedStream(world).filter((r): r is Post => r.kind === 'POST' && r.author === authorId)
      return clone(pageByCreatedAt(rows, cursor, pageSize))
    },

    /* ---- single post ---- */
    async get(id) { return clone(world.stamp(world.needPost(id))) },
    async create(command) {
      const p = newPost({
        postType: command.postType, visibility: command.visibility, text: command.textContent,
        location: command.locationName, sharedPostId: command.sharedPostId, soundId: command.soundId,
      })
      return insertPost(p)
    },
    async createMultipart(formData, opts) {
      opts?.onProgress?.(1)
      const files = formFiles(formData, 'files[]')
      const p = newPost({
        postType: formField(formData, 'postType') || undefined, visibility: formField(formData, 'visibility') || undefined,
        text: formField(formData, 'textContent') || '', location: formField(formData, 'locationName'),
        sharedPostId: formField(formData, 'sharedPostId'), soundId: formField(formData, 'soundId'),
        media: mediaFromFiles(files, 'post'),
      })
      return insertPost(p)
    },
    async edit(id, command, opts) {
      const p = world.needPost(id)
      canEdit(p)
      const row = p as any
      /* If-Match: a different version is the "changed on another device" conflict (post-actions DESIGN). */
      if (opts?.version != null && row.version != null && String(opts.version) !== String(row.version)) {
        throw apiError(409, 'VERSION_CONFLICT', 'This post changed on another device.')
      }
      if (command.textContent != null) {
        requireText(command.textContent, 'A post')
        p.body = String(command.textContent).trim()
      }
      if (command.visibility) p.visibility = command.visibility
      if (command.locationName !== undefined) p.location = command.locationName || null
      if (command.commentsOff !== undefined) row.commentsOff = !!command.commentsOff
      if (command.removeMediaId) {
        if ((p.media?.length || 0) <= 1) throw apiError(400, 'VALIDATION_FAILED', 'A post needs at least one photo.')
        p.media = (p.media || []).filter((m: any, i: number) => String(m.id ?? m.assetId ?? i) !== String(command.removeMediaId))
      }
      row.version = (Number(row.version) || 1) + 1
      row.editedAt = new Date().toISOString()
      return clone(p)
    },
    async removeMedia(id, mediaId, opts) {
      return gateway.edit(id, { removeMediaId: mediaId }, opts)
    },
    async editSettings(id, patch, opts) {
      return gateway.edit(id, patch, opts)
    },
    async editLayout(id, patch) {
      const p = world.needPost(id)
      canEdit(p)
      const prev = (p as any).layout || null
      const mode = patch.mode || prev?.mode || ((p.media?.length || 0) > 1 ? 'CAROUSEL' : 'SINGLE')
      const arr = patch.arrangement === undefined ? prev?.arrangement ?? null : patch.arrangement === 'AUTO' ? null : patch.arrangement
      ;(p as any).layout = {
        mode, frameMode: patch.frameMode || prev?.frameMode || 'FIRST', frameRatio: mode === 'GRID' || mode === 'MOSAIC' ? 1 : prev?.frameRatio ?? null,
        version: (prev?.version || 0) + 1, arrangement: mode === 'GRID' || mode === 'MOSAIC' ? arr : null,
      }
      return clone(p)
    },
    async remove(id) {
      /* Soft delete: idempotent (deleting a deleted post is fine), kept 30 days in Recently deleted. */
      if (trash.has(String(id))) return
      const p = world.needPost(id)
      canEdit(p)
      trash.set(p.id, { post: p, comments: comments.get(p.id), saved: saved.get(p.id), deletedAt: new Date().toISOString() })
      posts.delete(p.id)
      comments.delete(p.id)
      saved.delete(p.id)
    },
    async restore(id) {
      const t = trash.get(String(id))
      if (!t) {
        if (posts.has(String(id))) return clone(world.needPost(id))
        throw apiError(404, 'POST_NOT_FOUND', 'That post is no longer available.')
      }
      trash.delete(String(id))
      posts.set(t.post.id, t.post)
      if (t.comments) comments.set(t.post.id, t.comments)
      if (t.saved !== undefined) saved.set(t.post.id, t.saved)
      return clone(t.post)
    },
    deleted: {
      async list() {
        const items = [...trash.values()].map(t => ({
          id: String(t.post.id), type: (t.post as any).type || 'TEXT', thumbnailUrl: (t.post as any).media?.[0]?.url ?? null,
          deletedAt: t.deletedAt, purgeAfter: new Date(Date.parse(t.deletedAt) + 30 * 86_400_000).toISOString(),
        }))
        return { items, nextCursor: null }
      },
      async purge(id) { trash.delete(String(id)) },
    },
    media: mediaApi,

    /* ---- reactions ---- */
    async toggleReaction(id) {
      const p = world.needPost(id)
      world.guardToggle()
      p.liked = !p.liked
      p.myReaction = p.liked ? 'LIKE' : null
      p.likes = Math.max(0, p.likes + (p.liked ? 1 : -1))
      return { liked: p.liked }
    },
    async unreact(id) {
      const p = world.needPost(id)
      if (p.liked) { p.liked = false; p.myReaction = null; p.likes = Math.max(0, p.likes - 1) }
    },
    async reactedByMe(id) { return { reacted: world.needPost(id).liked } },
    async reactionHistory(userId, pageSize = 20) {
      if (userId !== me()) return []
      return [...posts.values()]
        .filter(p => p.liked)
        .slice(0, pageSize)
        .map(p => ({ userId, postId: p.id, createdAt: world.iso(world.now()) }))
    },

    /* ---- comments & replies ---- */
    /* The mock has no sorted pages: answer like an older server would, so the screen uses the oldest-first list. */
    async commentPage() { throw Object.assign(new Error('Not found'), { status: 404 }) },
    async comments(postId, { cursor, pageSize = 20 } = {}) {
      world.needPost(postId)
      const rows = (comments.get(postId) || []).map(c => world.stamp(c))
      return clone(pageByCreatedAt(rows, cursor, pageSize))
    },
    async addComment(postId, { text, mediaUrl = null, mediaType = null }) {
      const p = world.needPost(postId)
      const row = newComment(null, text, mediaUrl, mediaType)
      comments.set(postId, [row, ...(comments.get(postId) || [])])
      commentPost.set(row.id, postId)
      p.comments += 1
      return clone(row)
    },
    async replies(commentId, { pageSize = 20 } = {}) {
      needComment(commentId)
      return clone((replies.get(commentId) || []).slice(0, pageSize).map(c => world.stamp(c)))
    },
    async addReply(commentId, { text, mediaUrl = null }) {
      const { row: parent, postId } = needComment(commentId)
      const row = newComment(commentId, text, mediaUrl, null)
      replies.set(commentId, [...(replies.get(commentId) || []), row])
      commentPost.set(row.id, postId)
      parent.replyCount += 1
      world.needPost(postId).comments += 1
      return clone(row)
    },
    async editComment(commentId, text) {
      const { row } = needComment(commentId)
      if (row.author !== me()) throw apiError(403, 'FORBIDDEN', 'Only the author can change this comment.')
      requireText(text, 'A comment')
      row.body = String(text).trim()
      row.edited = true
      return clone(row)
    },
    async deleteComment(commentId) {
      const { row, list, postId } = needComment(commentId)
      if (row.author !== me()) throw apiError(403, 'FORBIDDEN', 'Only the author can delete this comment.')
      list.splice(list.indexOf(row), 1)
      const kids = replies.get(commentId) || []
      replies.delete(commentId)
      if (row.parentCommentId) {
        const parent = (comments.get(postId) || []).find(c => c.id === row.parentCommentId)
        if (parent) parent.replyCount = Math.max(0, parent.replyCount - 1)
      }
      const p = posts.get(postId)
      if (p) p.comments = Math.max(0, p.comments - 1 - kids.length)
    },
    async toggleCommentReaction(postId, commentId) {
      world.needPost(postId)
      const { row } = needComment(commentId)
      world.guardToggle()
      row.liked = !row.liked
      row.likes = Math.max(0, row.likes + (row.liked ? 1 : -1))
      return { liked: row.liked, reacted: row.liked }
    },
    async unreactComment(postId, commentId) {
      world.needPost(postId)
      const { row } = needComment(commentId)
      if (row.liked) { row.liked = false; row.likes = Math.max(0, row.likes - 1) }
    },

    /* ---- saves / shares / views ---- */
    async toggleSave(id, collection) {
      const p = world.needPost(id)
      world.guardToggle()
      p.saved = !p.saved
      p.saves = Math.max(0, p.saves + (p.saved ? 1 : -1))
      if (p.saved) {
        const entry = { savedAt: world.iso(world.tick()), collection: collection ?? null }
        saved.set(p.id, entry)
        p.savedAt = entry.savedAt
        p.savedCollectionName = entry.collection
      } else {
        saved.delete(p.id)
        p.savedAt = null
        p.savedCollectionName = null
      }
      return { saved: p.saved }
    },
    async unsave(id) {
      const p = world.needPost(id)
      if (p.saved) { p.saved = false; p.saves = Math.max(0, p.saves - 1); p.savedAt = null; p.savedCollectionName = null }
      saved.delete(p.id)
    },
    async savedByMe(id) { return { saved: world.needPost(id).saved } },
    async savedPosts(userId, { cursor, pageSize = 20 } = {}) {
      if (userId !== me()) throw apiError(403, 'FORBIDDEN', 'Saved posts are private.')
      const rows = [...saved.entries()]
        .map(([id, s]) => ({ ...world.stamp(posts.get(id)!), savedAt: s.savedAt, savedCollectionName: s.collection }))
        .filter(p => p.id)
        .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))
      const start = cursor ? rows.filter(r => String(r.savedAt) < String(cursor)) : rows
      return clone(start.slice(0, pageSize))
    },
    async share(id, caption) { return doShare(id, caption) },
    async sharesList(id, pageSize = 20) {
      world.needPost(id)
      return clone((shares.get(id) || []).slice(0, pageSize))
    },
    async shareLink(id) {
      const p = world.needPost(id)
      const token = `${p.id}`.replace(/[^a-z0-9]/gi, '') + 'x7k'
      return { shortUrl: `https://nibras.test/s/${token}`, canonicalUrl: `https://nibras.test/posts/${p.id}`, token, shareCount: p.shares }
    },
    async recordShare(id, caption) {
      const row = doShare(id, caption)
      return { ...row, shareCount: world.needPost(id).shares }
    },
    async recordView(id) {
      const p = world.needPost(id)
      // Unique-view counter: a repeat inside the window is a silent no-op.
      if (!world.viewed.has(p.id)) { world.viewed.add(p.id); p.views += 1 }
      return null
    },

    /* ---- people you may know ---- */
    async suggestions({ limit = 20 } = {}): Promise<RawPostSuggestion[]> {
      return suggestionRows().slice(0, limit).map(s => ({
        id: s.candidateId, candidateId: s.candidateId, userId: me(), score: s.score, storedScore: Math.round(s.score * 10),
        reason: s.reason, computedAt: s.computedAt,
      }))
    },
    async suggestionsDetailed({ limit = 20 } = {}) { return clone(suggestionRows().slice(0, limit)) },
    async dismissSuggestion(candidateId) { world.dismissedSuggestions.add(String(candidateId)) },
    async recomputeSuggestions() { /* 202: the recompute is async server-side */ },
  }
  return gateway
}

export function createMockGateways(world: PostsWorld = createPostsWorld()): Partial<Gateways> {
  return { posts: createPostsGateway(world) }
}
