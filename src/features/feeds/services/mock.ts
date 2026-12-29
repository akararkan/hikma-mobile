/* =========================================================
   Feeds — in-memory mock adapter (`feed`).

   Implements `FeedGateway` over the shared seeded world
   (../../posts/services/mockWorld): pages come back composed the way
   the server composes them (rows in order received, a Reels unit on
   the first page, opaque cursors, a session id handed back for the
   whole scroll). Feedback hides rows from later pages, likes and
   reactions mutate the same posts the posts gateway serves. Async,
   `ApiError` on failure. No network, no src/mocks, no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import type { Post } from '@/features/posts/types'
import {
  apiError, authorOf, clone, createPostsWorld, MOCK_NOW, mixedStream, pageByOffset, PEOPLE, type PostsWorld,
} from '@/features/posts/services/mockWorld'
import type {
  ActivitySharing, FeedEntry, FeedGateway, FeedPage, FeedStoryMeta, MutedFriend, ReactorsPage,
} from '../types'

const FRIENDS = new Set(['u-karwan', 'u-yusuf', 'u-zeynep'])

const I18N: Record<string, string> = {
  'social.liked.one': '{name} liked this',
  'social.liked.many': '{name} and {count} others liked this',
  'social.commented.one': '{name} commented on this',
  'why.following': 'You follow {name}',
  'why.friend_liked': 'People you follow reacted to this',
  'why.topic': 'You show interest in {topic}',
}

export function createFeedGateway(world: PostsWorld = createPostsWorld()): FeedGateway {
  const hiddenPosts = new Set<string>()
  const hiddenAuthors = new Set<string>()
  const feedback = new Map<string, { postId: string; scope: string; authorId?: string }>()
  const muted = new Map<string, MutedFriend>()
  const seenEvents = new Set<string>()
  let sessions = 0
  let sharing: ActivitySharing = { shareActivityWith: 'FOLLOWERS', shareLikes: true, shareComments: true, shareShares: true }

  const meta = (id: string, type: string, extra: Partial<FeedStoryMeta> = {}): FeedStoryMeta => ({
    id, type, social: null, featured: [], reasons: [], reactionTypes: [], namedLikers: [], ...extra,
  })

  const decorate = (rows: ReturnType<typeof mixedStream>): FeedEntry[] =>
    rows.map((r, i): FeedEntry => {
      const row: any = clone(world.stamp(r))
      if (i === 1 && row.kind === 'POST') {
        row._story = meta(`st-${row.id}`, 'FRIEND_LIKED', {
          social: {
            action: 'LIKED', placement: 'HEADER', total: 2, headline: { key: 'social.liked.many', params: { name: 'Karwan', count: 1 } },
            actors: [{ id: 'u-karwan', name: 'Karwan Ali', avatar: null, relationship: 'FOLLOWING' }],
          },
          reasons: ['FRIEND_LIKED'],
        })
      } else {
        row._story = meta(`st-${row.id}`, row.source === 'EXPLORE' ? 'RECOMMENDED' : 'ORIGINAL')
      }
      return row
    })

  const visible = () => mixedStream(world, hiddenPosts).filter(r => !hiddenAuthors.has(String(r.author)))

  const reelsUnit = (): FeedEntry => ({
    kind: 'REELS_UNIT', id: 'ru-1',
    reels: clone([...world.posts.values()].filter(p => p.type === 'REEL').slice(0, 4)),
    _story: { id: 'ru-1', type: 'REELS_UNIT' },
  })

  const page = (
    rows: ReturnType<typeof mixedStream>,
    { cursor, limit = 20, sessionId, withReels = false }: { cursor?: string | null; limit?: number; sessionId?: string | null; withReels?: boolean },
  ): FeedPage => {
    const { items, nextCursor } = pageByOffset(rows, cursor, limit)
    const entries = decorate(items)
    if (withReels && !cursor && entries.length > 3) entries.splice(3, 0, reelsUnit())
    return {
      items: entries, nextCursor, sessionId: sessionId || `fs-${++sessions}`,
      allCaughtUp: nextCursor === null, degraded: false,
    }
  }

  const likeNow = (id: string, type: string) => {
    const p = world.needPost(id)
    world.guardToggle()
    if (!p.liked) p.likes += 1
    p.liked = true
    p.myReaction = type
    return p
  }

  return {
    async forYou({ cursor, limit, sessionId } = {}) {
      return page(visible(), { cursor, limit, sessionId, withReels: true })
    },
    async following({ cursor, limit, sessionId, top = false } = {}) {
      const rows = visible().filter(r => r.source === 'FOLLOWING' || r.source === 'SELF')
      if (top) rows.sort((a, b) => ((b as Post).likes || 0) - ((a as Post).likes || 0))
      return page(rows, { cursor, limit, sessionId })
    },
    async friends({ cursor, limit, sessionId } = {}) {
      return page(visible().filter(r => FRIENDS.has(String(r.author))), { cursor, limit, sessionId })
    },
    async trending({ cursor, limit, scope = 'global' } = {}) {
      const rows = visible().filter((r): r is Post => r.kind === 'POST').sort((a, b) => b.likes - a.likes)
      void scope
      return page(rows, { cursor, limit })
    },
    async research({ cursor, limit } = {}) {
      return page(visible().filter(r => r.kind === 'RESEARCH'), { cursor, limit })
    },
    async questions({ cursor, limit } = {}) {
      return page(visible().filter(r => r.kind === 'QUESTION'), { cursor, limit })
    },
    async newCount(since) {
      const t = since ? Date.parse(String(since)) : NaN
      const floor = Number.isNaN(t) ? MOCK_NOW : t
      const count = visible().filter(r => r.source !== 'SELF' && Date.parse(String(r.createdAt)) > floor).length
      return { count }
    },

    async impressions({ events = [] }) {
      let accepted = 0
      let duplicates = 0
      for (const e of events) {
        if (seenEvents.has(e.eventId)) duplicates += 1
        else { seenEvents.add(e.eventId); accepted += 1 }
      }
      return { accepted, duplicates, ignored: 0 }
    },
    async feedback({ postId, kind, scope = 'POST' }) {
      const p = world.needPost(postId)
      const id = world.nextId('fb')
      feedback.set(id, { postId, scope, authorId: p.author })
      if (kind === 'HIDE' || kind === 'NOT_INTERESTED' || kind === 'SHOW_FEWER') {
        if (scope === 'AUTHOR') hiddenAuthors.add(p.author)
        else hiddenPosts.add(postId)
      }
      return { feedbackId: id }
    },
    async undoFeedback(feedbackId) {
      const f = feedback.get(feedbackId)
      if (!f) return
      feedback.delete(feedbackId)
      hiddenPosts.delete(f.postId)
      if (f.authorId && f.scope === 'AUTHOR') hiddenAuthors.delete(f.authorId)
    },
    async muteFriendActivity(actorId) {
      muted.set(actorId, { userId: actorId, name: authorOf(actorId).full })
      return { muted: true }
    },
    async unmuteFriendActivity(actorId) { muted.delete(actorId) },
    async mutedFriendActivity() { return clone([...muted.values()]) },

    async why(postId) {
      const p = world.needPost(postId)
      return {
        reasons: [
          { code: 'FOLLOWS_AUTHOR', i18nKey: 'why.following', params: { name: p._author.full } },
          { code: 'FRIEND_LIKED', i18nKey: 'why.friend_liked' },
        ],
        controls: [
          { id: 'SHOW_FEWER', i18nKey: 'why.control.show_fewer' },
          { id: 'MUTE_FRIEND_ACTIVITY', i18nKey: 'why.control.mute_friend' },
        ],
      }
    },
    async reactors(postId, limit = 30): Promise<ReactorsPage> {
      const p = world.needPost(postId)
      const items = PEOPLE.filter(x => x.id !== world.meId).slice(0, Math.min(limit, Math.max(0, p.likes))).map((x, i) => ({
        userId: x.id, displayName: `${x.fname} ${x.lname}`, avatarUrl: null,
        reaction: (['LIKE', 'LOVE', 'INSIGHT', 'SUPPORT'] as const)[i % 4],
        relationship: FRIENDS.has(x.id) ? 'FOLLOWING' : null, viewerFollows: FRIENDS.has(x.id),
      }))
      return { items, total: p.likes }
    },
    async like(postId) {
      likeNow(postId, 'LIKE')
      return { reacted: true }
    },
    async unlike(postId) {
      const p = world.needPost(postId)
      if (p.liked) { p.liked = false; p.myReaction = null; p.likes = Math.max(0, p.likes - 1) }
      return { reacted: false }
    },
    async react(postId, type) {
      const p = likeNow(postId, type)
      return { reacted: true, type: p.myReaction }
    },
    async comments(postId, { sort = 'relevant', offset = 0, pageSize = 20 } = {}) {
      world.needPost(postId)
      const rows = [...(world.comments.get(postId) || [])].map(c => world.stamp(c))
      if (sort === 'relevant') rows.sort((a, b) => b.likes - a.likes)
      else if (sort === 'oldest') rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      return clone(rows.slice(offset, offset + pageSize))
    },

    async activitySharing() { return { ...sharing } },
    async setActivitySharing(patch) {
      if (patch.shareActivityWith && !['EVERYONE', 'FOLLOWERS', 'MUTUALS', 'NOBODY'].includes(patch.shareActivityWith)) {
        throw apiError(400, 'VALIDATION_FAILED', 'Choose who can see your activity.', { details: { field: 'shareActivityWith' } })
      }
      sharing = { ...sharing, ...patch }
      return { ...sharing }
    },
    async i18n(lang = 'en') {
      return { language: lang, needsNativeReview: lang !== 'en', strings: { ...I18N } }
    },
  }
}

export function createMockGateways(world: PostsWorld = createPostsWorld()): Partial<Gateways> {
  return { feed: createFeedGateway(world) }
}
