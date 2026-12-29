/* =========================================================
   Reels — in-memory mock adapters (`reels`, `sounds`).

   Implement `ReelsGateway` / `SoundsGateway` over the shared seeded
   world (../../posts/services/mockWorld). A reel is a post
   (type REEL), so likes and saves made through the posts or feed
   mocks are visible here when the same world is passed to each.
   Watch events and watch history are real state; the engine feed
   hands back an opaque cursor and a session id. Async, `ApiError`
   on failure. No network, no src/mocks, no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import {
  apiError, authorOf, clone, createPostsWorld, pageByCreatedAt, pageByOffset, type PostsWorld,
} from '@/features/posts/services/mockWorld'
import type { Reel, ReelsGateway, Sound, SoundsGateway, WatchedReel } from '../types'

const FOLLOWING = new Set(['u-karwan', 'u-yusuf', 'u-zeynep'])
const MAX_EVENT_BATCH = 50

export function createReelsGateway(world: PostsWorld = createPostsWorld()): ReelsGateway {
  let sessions = 0
  let batches = 0
  const events = new Set<string>()
  const eventCounts: Record<string, number> = {}

  const allReels = (): Reel[] => {
    const rows = [...world.posts.values()].filter((p): p is Reel => p.type === 'REEL')
    rows.forEach(r => world.stamp(r))
    return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }
  const needReel = (id: string): Reel => {
    const p = world.posts.get(String(id))
    if (!p || p.type !== 'REEL') throw apiError(404, 'POST_NOT_FOUND', 'That reel is no longer available.')
    return p as Reel
  }
  const ranked = () => allReels().sort((a, b) => (b.likes + b.views / 50) - (a.likes + a.views / 50))

  const watchedRow = (w: PostsWorld['watched'][number]): WatchedReel => {
    const r = world.posts.get(w.reelId)
    return {
      id: w.id, reelId: w.reelId, watchedSeconds: w.watchedSeconds, title: r?.body || '', mediaUrl: r?.videoUrl || null,
      thumb: r?.media[0]?.poster || null, durationSeconds: r ? Math.round(((r as Reel).durationMs || 0) / 1000) || null : null,
      _author: authorOf(r?.author || ''), time: '0s',
    }
  }

  return {
    async forYou({ pageSize = 20 } = {}) { return clone(ranked().slice(0, pageSize)) },
    async feedV2({ cursor, batch = 10, sessionId } = {}) {
      const { items, nextCursor } = pageByOffset(ranked(), cursor, batch)
      const upcoming = nextCursor ? pageByOffset(ranked(), nextCursor, 2).items : []
      return {
        items: clone(items), nextCursor, sessionId: sessionId || `rs-${++sessions}`, batchId: `rb-${++batches}`,
        allCaughtUp: nextCursor === null, wellbeing: null,
        prefetch: upcoming.map(r => ({ reelId: r.id, url: r.videoUrl })),
      }
    },
    async sendEvents(reelId, batch) {
      needReel(reelId)
      if (!Array.isArray(batch) || !batch.length) throw apiError(400, 'VALIDATION_FAILED', 'Send at least one event.', { details: { field: 'events' } })
      if (batch.length > MAX_EVENT_BATCH) throw apiError(400, 'VALIDATION_FAILED', `At most ${MAX_EVENT_BATCH} events per call.`, { details: { field: 'events', maxSize: MAX_EVENT_BATCH } })
      let accepted = 0
      let ignored = 0
      let duplicates = 0
      for (const e of batch as Record<string, any>[]) {
        if (e.reelId && String(e.reelId) !== String(reelId)) { ignored += 1; continue }
        if (events.has(e.eventId)) { duplicates += 1; continue }
        events.add(e.eventId)
        eventCounts[e.type] = (eventCounts[e.type] || 0) + 1
        accepted += 1
      }
      return { accepted, ignored, duplicates }
    },
    async endSession(sessionId) {
      if (!sessionId) throw apiError(400, 'MISSING_PARAMETER', 'sessionId is required.')
      return null
    },
    async following({ cursor, pageSize = 20 } = {}) {
      return clone(pageByCreatedAt(allReels().filter(r => FOLLOWING.has(r.author)), cursor, pageSize))
    },
    /* The gated cursor feeds (same shape as the real GET /reels/latest and /reels/following). */
    async latest({ cursor, limit = 20 } = {}) {
      const { items, nextCursor } = pageByOffset(allReels(), cursor, limit)
      return { items: clone(items), nextCursor }
    },
    async followingV2({ cursor, limit = 20 } = {}) {
      const { items, nextCursor } = pageByOffset(allReels().filter(r => FOLLOWING.has(r.author)), cursor, limit)
      return { items: clone(items), nextCursor }
    },
    async link(reelId) {
      needReel(reelId)
      return { url: `https://nibras.app/reels/${reelId}`, webUrl: `https://nibras.app/reels/${reelId}`, appUrl: `nibras://reels/${reelId}` }
    },
    async reportReasons() {
      return ['SPAM', 'HARASSMENT', 'HATE_SPEECH', 'MISINFORMATION', 'NUDITY_SEXUAL', 'VIOLENCE', 'IMPERSONATION', 'SELF_HARM', 'COPYRIGHT', 'OTHER']
        .map(code => ({ code, i18nKey: `report.reason.${code}` }))
    },
    async report(reelId, { reason }) {
      const r = needReel(reelId)
      return { reportId: world.nextId('rp'), reason, hidden: true, canBlock: true, creatorId: r.author }
    },
    async byAuthor(authorId, { cursor, pageSize = 20 } = {}) {
      return clone(pageByCreatedAt(allReels().filter(r => r.author === authorId), cursor, pageSize))
    },
    async feed({ size, pageSize = 20 } = {}) { return clone(allReels().slice(0, size || pageSize)) },
    async recordWatch(postId, watchedSeconds = 0) {
      const r = needReel(postId)
      r.views += 1
      world.watched.unshift({ id: world.nextId('rv'), reelId: r.id, watchedSeconds, at: world.iso(world.tick()) })
      return null
    },
    async watched({ page = 0, size = 20 } = {}) {
      const items = world.watched.slice(page * size, page * size + size).map(watchedRow)
      // The real envelope lies about totals; "more?" is inferred from a full window.
      return { items, total: null, hasMore: items.length >= size, page }
    },
    async deleteWatched(reelViewId) {
      const i = world.watched.findIndex(w => w.id === String(reelViewId))
      if (i < 0) throw apiError(404, 'REEL_VIEW_NOT_FOUND', 'That watch entry no longer exists.')
      world.watched.splice(i, 1)
    },
    async clearWatched() { world.watched.length = 0 },

    /* ---- Reels viewer contract — same semantics as the real endpoints. */
    async item(reelId) { return clone(needReel(reelId)) },
    async setLike(reelId, liked) {
      const r = needReel(reelId)
      if (!!r.liked !== liked) { r.liked = liked; r.likes = Math.max(0, r.likes + (liked ? 1 : -1)) }
      return { liked: !!r.liked, likes: r.likes }
    },
    async setSave(reelId, saved) {
      const r = needReel(reelId)
      if (!!r.saved !== saved) { r.saved = saved; r.saves = Math.max(0, (r.saves || 0) + (saved ? 1 : -1)) }
      return { saved: !!r.saved, saves: r.saves || 0 }
    },
    async setRepost(reelId, reposted) {
      const r: any = needReel(reelId)
      const was = !!r._reposted
      r._reposted = reposted
      r._reposts = Math.max(0, (r._reposts || 0) + (was === reposted ? 0 : reposted ? 1 : -1))
      return { reposted, reposts: r._reposts }
    },
    async share(reelId, body) {
      const r = needReel(reelId)
      r.shares += 1
      return { shares: r.shares, link: `https://nibras.example/reels/${reelId}`, sent: body.conversationIds || [], failed: [] }
    },
    async notInterested(reelId, scope = 'REEL') { needReel(reelId); return { feedbackId: world.nextId('fb'), scope } },
    async insights(reelId) {
      const r = needReel(reelId)
      return { views: r.views, likes: r.likes, comments: r.comments, shares: r.shares, saves: r.saves || 0, watchTimeMs: 0, followersGained: 0 }
    },
    async translate() { throw apiError(501, 'TRANSLATION_UNAVAILABLE', 'Translation is not available yet.') },
    async sendViewerEvents(batch) { return { accepted: batch.length, ignored: 0, duplicates: 0 } },
    async update(reelId, body) {
      const r: any = needReel(reelId)
      if (typeof body.caption === 'string') r.body = body.caption
      return clone(r)
    },
    async setPinned(reelId) { needReel(reelId) },
    async setArchived(reelId) { needReel(reelId) },
    async remove(reelId) {
      const r = needReel(reelId)
      world.posts.delete(String(r.id))
    },

    /* Comments, downloads, remixes and collections: the mock answers like an
       older server (404), so the screens exercise their fallbacks. */
    async comments() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async addComment() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async editComment() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async deleteComment() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async setCommentPinned() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async startDownload() { throw apiError(403, 'DOWNLOAD_DISABLED', 'Downloads are off for this reel.') },
    async downloadStatus() { throw apiError(403, 'DOWNLOAD_DISABLED', 'Downloads are off for this reel.') },
    async remix() { throw apiError(403, 'REMIX_DISABLED', 'Remixes are off for this reel.') },
    async remixStatus() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async collections() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async createCollection() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async renameCollection() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async deleteCollection() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async moveToCollection() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async creatorSettings() { throw apiError(404, 'NOT_FOUND', 'Not found') },
    async setCreatorSettings() { throw apiError(404, 'NOT_FOUND', 'Not found') },
  }
}

export function createSoundsGateway(world: PostsWorld = createPostsWorld()): SoundsGateway {
  const out = (s: Sound): Sound => {
    const { _useCount, ...rest } = s
    void _useCount
    return clone(rest as Sound)
  }
  const needSound = (id: string) => {
    const s = world.sounds.get(String(id))
    if (!s) throw apiError(404, 'SOUND_NOT_FOUND', 'That sound is no longer available.')
    return s
  }
  const usedBy = (id: string) => [...world.reelSound.entries()].filter(([, sid]) => sid === id).map(([rid]) => rid)

  return {
    async get(id) { return out(needSound(id)) },
    async search(q, { category, limit = 20 } = {}) {
      const term = String(q || '').trim().toLowerCase()
      if (!term) return []
      const n = Math.max(1, Math.min(100, Number(limit) || 20))
      return [...world.sounds.values()]
        .filter(s => s.status === 'APPROVED' && (!category || s.category === category))
        .filter(s => `${s.title} ${s.artistName}`.toLowerCase().includes(term))
        .sort((a, b) => (b._useCount || 0) - (a._useCount || 0))
        .slice(0, n)
        .map(out)
    },
    async byCategory(category, { cursor, pageSize = 20 } = {}) {
      const rows = [...world.sounds.values()]
        .filter(s => s.category === category && s.status === 'APPROVED')
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      return pageByCreatedAt(rows, cursor, pageSize).map(out)
    },
    async posts(id, pageSize = 20) {
      needSound(id)
      return usedBy(id).slice(0, pageSize).map(rid => {
        const r = world.posts.get(rid)!
        return { soundId: id, postId: rid, authorId: r.author, createdAt: r.createdAt || '' }
      })
    },
    async usage(id) {
      const s = needSound(id)
      return { soundId: id, useCount: (s._useCount || 0) + usedBy(id).length }
    },
    async upload() {
      // Sounds are admin-curated now; regular users get a plain 403.
      throw apiError(403, 'FORBIDDEN', 'Only moderators can add sounds to the library.')
    },
  }
}

export function createMockGateways(world: PostsWorld = createPostsWorld()): Partial<Gateways> {
  return { reels: createReelsGateway(world), sounds: createSoundsGateway(world) }
}
