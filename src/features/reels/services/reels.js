/* =========================================================
   Reels service — the reel-SPECIFIC slice of the post API.

   A reel is a post (postType=REEL), so CREATION is NOT here —
   reels are created through the generic post create with
   postType=REEL (see posts.create / posts.createMultipart;
   the backend additionally fans REELs into reels_by_day, §6.1).

   These are the endpoints that are reel-only and therefore kept
   separate from the generic post handling:
     - global reels discover feed   → POST_API §7.3
     - reel-watch view (REEL_WATCH) → POST_API §13.1 / §26
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { assetUrl } from '@/shared/api/config.js'
import { postFromFeedItem, authorFrom, timeAgo, reelCardFrom, commentFrom } from '@/shared/api/adapters.js'

/** Reel comment (= the post CommentResponse + `pinned` / `featured`, contract §2 + v2 §H). */
function reelCommentFrom(dto) {
  return { ...commentFrom(dto || {}), pinned: !!dto?.pinned, featured: !!dto?.featured }
}

const idemHeaders = key => (key ? { headers: { 'Idempotency-Key': key } } : {})

/** ReelViewResponse (watch-history entry) → view shape.
 *  NOTE: today's ReelViewMapper populates only `reel.id` — textPreview /
 *  mediaUrl / author arrive null, so screens hydrate the clip via
 *  posts.get(reelId). The fields are still mapped for the day the backend
 *  fills them in. */
function reelViewFrom(dto) {
  const r = dto.reel || {}
  return {
    id: dto.id,                                  // reelViewId (for delete)
    reelId: r.id,
    watchedSeconds: dto.watchedSeconds || 0,
    title: r.textPreview || '',
    mediaUrl: assetUrl(r.mediaUrl),
    thumb: assetUrl(r.thumbnailUrl || r.mediaUrl),
    durationSeconds: r.durationSeconds || null,
    // ReelViewResponse.AuthorSummary spells the avatar `avatarUrl`, not the
    // `profileImage` the shared adapter reads — normalize before adapting.
    _author: authorFrom(r.author && { ...r.author, profileImage: r.author.profileImage ?? r.author.avatarUrl }, r.author?.id),
    time: dto.timeAgo || timeAgo(dto.watchedAt),
  }
}

export const reels = {
  /* GET /api/v1/posts/reels/for-you — ranked discover feed (engagement ×
     recency-decay × follow-boost). Auth optional; anon gets global ranking. */
  async forYou({ pageSize = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/reels/for-you', { pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* GET /api/v1/reels/feed — the Reels engine (spec §14): retrieval from many
     sources, eligibility, ranking, sequencing, friend and exploration slots.
     The server owns the session: send `sessionId` back with every following
     request of one scroll (omit it to start a fresh one). `nextCursor` is
     opaque. `allCaughtUp` means "no more good reels" — the end, not an error;
     the server never pads with filler. `wellbeing` carries the break nudge.
     Auth required (401 anonymous) — callers fall back to forYou(). */
  async feedV2({ cursor, batch = 10, sessionId, signal } = {}) {
    const res = await http.get('/api/v1/reels/feed', { cursor, batch, sessionId }, { signal })
    return {
      items: (res?.items || []).map(reelCardFrom),
      nextCursor: res?.nextCursor || null,
      sessionId: res?.sessionId || sessionId || null,
      batchId: res?.batchId || null,
      allCaughtUp: !!res?.allCaughtUp,
      wellbeing: res?.wellbeing || null,
      prefetch: res?.prefetch || [],
    }
  },

  /* POST /api/v1/reels/{id}/events — raw watch observations for ONE reel (≤50
     per call; events naming another reel are ignored). The server derives
     qualified / fast-skip / completed itself. 202 {accepted, ignored, duplicates}. */
  sendEvents(reelId, events) {
    return http.post(`/api/v1/reels/${reelId}/events`, { events })
  },

  /* POST /api/v1/reels/session/end — frees the server-side session state. */
  endSession(sessionId) {
    return http.post(`/api/v1/reels/session/end?sessionId=${encodeURIComponent(sessionId)}`, {})
  },

  /* GET /api/v1/reels/latest — EVERYTHING, newest first, one cursor. Unlike the older day-bucketed
     GET /posts/reels it goes through the same hard gate as every feed (blocks, mutes, "not
     interested", privacy, held reels), so a reel you hid does not come back here. `nextCursor`
     null = the end. An older server answers 404/405 — the caller falls back to feed({day}). */
  async latest({ cursor, limit = 20, signal } = {}) {
    const res = await http.get('/api/v1/reels/latest', { cursor, limit }, { signal })
    return { items: (res?.items || []).map(reelCardFrom), nextCursor: res?.nextCursor || null }
  },

  /* GET /api/v1/reels/following — only creators the viewer follows, newest first, the same gate
     and cursor as latest(). Auth required (401 anonymous). Older server → 404/405 → following(). */
  async followingV2({ cursor, limit = 20, signal } = {}) {
    const res = await http.get('/api/v1/reels/following', { cursor, limit }, { signal })
    return { items: (res?.items || []).map(reelCardFrom), nextCursor: res?.nextCursor || null }
  },

  /* GET /api/v1/reels/{id}/link → { url, webUrl, appUrl } — read-only, does NOT count a share. */
  link(reelId) { return http.get(`/api/v1/reels/${reelId}/link`) },

  /* GET /api/v1/reels/report-reasons → [{ code, i18nKey }];
     POST /api/v1/reels/{id}/report { reason, details? } → { reportId, hidden, canBlock, creatorId }.
     Files a normal safety report AND hides the reel for the reporter at once. */
  reportReasons() { return http.get('/api/v1/reels/report-reasons') },
  report(reelId, body) { return http.post(`/api/v1/reels/${reelId}/report`, body) },

  /* GET /api/v1/posts/reels/following — reels from accounts the viewer
     follows, newest first. Auth required; anon → empty list. Cursor = the
     createdAt of the last item from the previous page. */
  async following({ cursor, pageSize = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/reels/following', { cursor, pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* REELS_API §17.2  GET /api/v1/posts/reels/by-author/{authorId}
     Reel-only slice of an author's posts, newest first, cursor-paginated —
     the profile Reels tab. Pairs with reelCount from /users/{id}/stats so the
     tab count and list always agree (don't client-filter the mixed by-author
     feed — a 20-row page can contain zero reels). */
  async byAuthor(authorId, { cursor, pageSize = 20, signal } = {}) {
    const rows = await http.get(`/api/v1/posts/reels/by-author/${authorId}`, { cursor, pageSize }, { signal })
    return (rows || []).map(postFromFeedItem)
  },

  /* §7.3  GET /api/v1/posts/reels   (alias: GET /api/v1/posts/feed/reels)
     Global, day-bucketed by UTC date, chronological within a day.
     `day` = 'YYYY-MM-DD' (UTC); omit for today. Anonymous-safe. Legacy
     discover — prefer for-you/following above.

     TRAP: same alias resolution as posts.feed's `limit` — the controller reads
     `size > 0 ? size : pageSize` and `size` itself DEFAULTS TO 20, so there is
     no request in which `pageSize` is read: sending `pageSize=50` alone
     silently returns 20 rows. The effective size is therefore always sent as
     `size`. (reels.md §1 documents `size` as the precedence-taking legacy
     alias; the controller default makes it always win.) */
  async feed({ day, size, pageSize = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/reels', { day, size: size || pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* REELS_API §12.1  POST /api/v1/posts/{postId}/reels/view
     Records a watch SESSION (not deduped) carrying `watchedSeconds` in the
     JSON body → drives the "Watched reels" history. It ALSO bumps the post's
     unique-view counter server-side (ReelViewServiceImpl.recordWatch calls
     CassandraViewService.recordView — Redis-NX deduped, 7-day window), so do
     NOT pair it with posts.recordView: the second call is a guaranteed dedup
     no-op. Auth required (401 anonymous). Fire-and-forget after a dwell
     threshold. */
  recordWatch(postId, watchedSeconds = 0) {
    return http.post(`/api/v1/posts/${postId}/reels/view`, { watchedSeconds })
  },

  /* REELS_API §12.2-12.4  reel-specific watch history */
  async watched({ page = 0, size = 20 } = {}) {
    const res = await http.get('/api/v1/users/me/reels/watched', { page, size })
    const items = (res?.content || []).map(reelViewFrom)
    /* The envelope LIES here (activity.md §5.2): the backend builds
       PageImpl(content, pageable, content.size()), so totalElements is only
       the returned window and `last` is always true. There is no real total,
       and "more?" can only be inferred from a full window. */
    return {
      items,
      total: null,
      hasMore: items.length >= size,
      page: res?.number ?? page,
    }
  },
  /* ---- Reels viewer contract (backend docs/feed/REELS_VIEWER.md) ----------
     Set-not-flip writes: PUT sets, DELETE clears, so a retried or doubled tap
     can never undo itself. The Idempotency-Key lets the server drop a replay
     of the SAME tap. On an older backend these 404/405 and the caller falls
     back to the post endpoints. */
  async item(reelId) {
    return reelCardFrom(await http.get(`/api/v1/reels/${reelId}`))
  },
  setLike(reelId, liked, idempotencyKey) {
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}
    return liked
      ? http.put(`/api/v1/reels/${reelId}/like`, {}, { headers })
      : http.del(`/api/v1/reels/${reelId}/like`, { headers })
  },
  setSave(reelId, saved, collection) {
    return saved
      ? http.put(`/api/v1/reels/${reelId}/save`, collection ? { collection } : {})
      : http.del(`/api/v1/reels/${reelId}/save`)
  },
  setRepost(reelId, reposted) {
    return reposted ? http.put(`/api/v1/reels/${reelId}/repost`, {}) : http.del(`/api/v1/reels/${reelId}/repost`)
  },
  share(reelId, body) { return http.post(`/api/v1/reels/${reelId}/share`, body) },
  notInterested(reelId, scope = 'REEL') { return http.post(`/api/v1/reels/${reelId}/not-interested`, { scope }) },
  insights(reelId) { return http.get(`/api/v1/reels/${reelId}/insights`) },
  translate(reelId, to) { return http.post(`/api/v1/reels/${reelId}/translate?to=${encodeURIComponent(to)}`, {}) },
  sendViewerEvents(events) { return http.post('/api/v1/reels/events', { events }) },
  update(reelId, body) { return http.patch(`/api/v1/reels/${reelId}`, body) },
  /* DELETE /reels/{id} removes the post AND the reel's own rows (pin, translations, download copies); the plain post
     delete leaves a pin behind that still counts toward the pin limit. An older server without the route → post delete. */
  async remove(reelId) {
    try {
      return await http.del(`/api/v1/reels/${reelId}`)
    } catch (e) {
      if ((e?.status === 404 || e?.status === 405) && !e?.code) return http.del(`/api/v1/posts/${reelId}`)
      throw e
    }
  },
  setPinned(reelId, pinned) { return pinned ? http.put(`/api/v1/reels/${reelId}/pin`, {}) : http.del(`/api/v1/reels/${reelId}/pin`) },
  setArchived(reelId, archived) { return archived ? http.put(`/api/v1/reels/${reelId}/archive`, {}) : http.del(`/api/v1/reels/${reelId}/archive`) },

  /* ---- comments (contract §2, v2 §H): cursor paging, pinned + featured rows,
     `commentsEnabled`. Replies stay on the post endpoints (contract §2 notes). */
  async comments(reelId, { sort = 'top', cursor, limit = 20, signal } = {}) {
    const res = await http.get(`/api/v1/reels/${reelId}/comments`, { sort, cursor, limit }, { signal })
    return {
      items: (res?.items || []).map(reelCommentFrom),
      nextCursor: res?.nextCursor || null,
      pinnedCommentId: res?.pinnedCommentId || null,
      commentsEnabled: res?.commentsEnabled !== false,
      count: typeof res?.count === 'number' ? res.count : null,
    }
  },
  async addComment(reelId, { text, replyTo }, idempotencyKey) {
    return reelCommentFrom(await http.post(`/api/v1/reels/${reelId}/comments`, replyTo ? { text, replyTo } : { text }, idemHeaders(idempotencyKey)))
  },
  editComment(reelId, commentId, text) { return http.patch(`/api/v1/reels/${reelId}/comments/${commentId}`, { text }) },
  deleteComment(reelId, commentId) { return http.del(`/api/v1/reels/${reelId}/comments/${commentId}`) },
  setCommentPinned(reelId, commentId, pinned) {
    return pinned
      ? http.put(`/api/v1/reels/${reelId}/comments/${commentId}/pin`, {})
      : http.del(`/api/v1/reels/${reelId}/comments/${commentId}/pin`)
  },

  /* ---- v2 extras (contract "v2 extras"). Every one 404/405s on an older server. */
  /** §C: starts (or re-reads) the watermarked-MP4 job. `{jobId, status: PENDING|READY, url, expiresAt}`. */
  startDownload(reelId) { return http.post(`/api/v1/reels/${reelId}/download`, {}) },
  downloadStatus(reelId) { return http.get(`/api/v1/reels/${reelId}/download`) },
  /** §D: `{mediaId, audio: ORIGINAL|MINE|BOTH, caption}` → `{remixId, status, reelId}`. */
  remix(reelId, body, idempotencyKey) { return http.post(`/api/v1/reels/${reelId}/remix`, body, idemHeaders(idempotencyKey)) },
  remixStatus(remixId) { return http.get(`/api/v1/reels/remixes/${remixId}`) },

  /* §B: saved collections. The default bucket is `name: null` ("All saved"). */
  async collections() {
    const rows = await http.get('/api/v1/me/collections')
    return (Array.isArray(rows) ? rows : []).map(r => ({
      name: r?.name ?? null,
      count: Number(r?.count) || 0,
      coverUrl: r?.coverUrl ? assetUrl(r.coverUrl) : null,
      updatedAt: r?.updatedAt || null,
    }))
  },
  createCollection(name) { return http.post('/api/v1/me/collections', { name }) },
  renameCollection(name, next) { return http.patch(`/api/v1/me/collections/${encodeURIComponent(name)}`, { name: next }) },
  deleteCollection(name, deleteItems = false) {
    return http.del(`/api/v1/me/collections/${encodeURIComponent(name)}`, { query: { deleteItems } })
  },
  /* §C: the creator's defaults for reels created from now on. */
  async creatorSettings() {
    const r = await http.get('/api/v1/reels/settings')
    return { allowDownload: !!r?.allowDownload, allowRemix: !!r?.allowRemix }
  },
  async setCreatorSettings(body) {
    const r = await http.put('/api/v1/reels/settings', body)
    return { allowDownload: !!r?.allowDownload, allowRemix: !!r?.allowRemix }
  },
  moveToCollection(name, postId) { return http.put(`/api/v1/me/collections/${encodeURIComponent(name)}/items/${postId}`, {}) },

  deleteWatched(reelViewId) { return http.del(`/api/v1/users/me/reels/watched/${reelViewId}`) },
  clearWatched()            { return http.del('/api/v1/users/me/reels/watched') },
}
