/* =========================================================
   Feed service — /api/v1/feed, the personalised feed (v2).

   One request per page, every surface the same shape:
     { feedSessionId, requestId, degraded, items[], nextCursor, allCaughtUp }

   Rules the screens rely on (docs/feed/FEED_V2.md in the backend):
     · items are rendered IN ORDER RECEIVED — the server composes the page
       (slot budgets, diversity) and a client re-sort fights it;
     · `nextCursor` is opaque and authoritative; null = the end;
     · pass `feedSessionId` back with every page of one scroll so the server
       can hold "one story per post" and the friend-activity budget across
       pages — start a NEW session on pull-to-refresh by omitting it.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { storyFrom } from '@/shared/api/adapters.js'

function page(res) {
  return {
    items: (res?.items || []).map(storyFrom),
    nextCursor: res?.nextCursor || null,
    sessionId: res?.feedSessionId || null,
    allCaughtUp: !!res?.allCaughtUp,
    degraded: !!res?.degraded,
  }
}

export const feed = {
  /** GET /feed/for-you — followed posts, friend activity, interests, discovery, a Reels unit. */
  async forYou({ cursor, limit = 20, sessionId, signal } = {}) {
    return page(await http.get('/api/v1/feed/for-you', { cursor, limit, sessionId }, { signal }))
  },
  /** GET /feed/following — strict chronological ("Latest"); `top` ranks the same window. */
  async following({ cursor, limit = 20, sessionId, top = false, signal } = {}) {
    return page(await http.get('/api/v1/feed/following', { cursor, limit, sessionId, order: top ? 'top' : undefined }, { signal }))
  },
  async friends({ cursor, limit = 20, sessionId, signal } = {}) {
    return page(await http.get('/api/v1/feed/friends', { cursor, limit, sessionId }, { signal }))
  },
  /** scope: global | region | topic | community (+ scopeId for topic / community). */
  async trending({ cursor, limit = 20, scope, scopeId, signal } = {}) {
    return page(await http.get('/api/v1/feed/trending', { cursor, limit, scope, scopeId }, { signal }))
  },
  async research({ cursor, limit = 20, signal } = {}) {
    return page(await http.get('/api/v1/feed/research', { cursor, limit }, { signal }))
  },
  async questions({ cursor, limit = 20, signal } = {}) {
    return page(await http.get('/api/v1/feed/questions', { cursor, limit }, { signal }))
  },
  /** How many followed posts are newer than `since` (an ISO instant or a feed cursor) — the "New posts" pill. */
  newCount(since) { return http.get('/api/v1/feed/new-count', { since }) },

  /* ---- what the viewer DOES to the feed ---- */

  /** Batched, idempotent by eventId. The server decides what counts as a qualified impression. */
  impressions({ requestId, surface = 'FOR_YOU', events }) {
    return http.post('/api/v1/feed/impressions', { requestId, surface, events })
  },
  /** kind: HIDE | NOT_INTERESTED | SHOW_FEWER | MORE_LIKE_THIS · scope: POST | AUTHOR | TOPIC. → { feedbackId } */
  feedback(args) {
    /* `contentType` (POST | RESEARCH | QUESTION) lets the same model teach the feed about papers and questions
       (FEED_V2.md "Feedback … for research papers and questions"); omitted, the server detects it from the id. */
    const { postId, kind, scope = 'POST', reason, surface = 'FOR_YOU', contentType } = args
    return http.post('/api/v1/feed/feedback', { postId, kind, scope, reason, surface, contentType: contentType || undefined })
  },
  undoFeedback(feedbackId) { return http.del(`/api/v1/feed/feedback/${feedbackId}`) },
  muteFriendActivity(actorId) { return http.post('/api/v1/feed/mute-friend-activity', { actorId }) },
  unmuteFriendActivity(actorId) { return http.del(`/api/v1/feed/mute-friend-activity/${actorId}`) },
  mutedFriendActivity() { return http.get('/api/v1/feed/mute-friend-activity') },

  /* ---- explanations and reactions ---- */

  /** Posts keep their original route; papers and questions use the type-neutral alias. */
  why(postId, type) {
    return type && type !== 'POST'
      ? http.get(`/api/v1/feed/items/${postId}/why-seeing-this`, { type })
      : http.get(`/api/v1/posts/${postId}/why-seeing-this`)
  },
  reactors(postId, limit = 30) { return http.get(`/api/v1/posts/${postId}/reactors`, { limit }) },
  /** Idempotent: a duplicated request records one like. */
  like(postId) { return http.post(`/api/v1/posts/${postId}/like`, {}) },
  unlike(postId) { return http.del(`/api/v1/posts/${postId}/like`) },
  /** type: LIKE | LOVE | INSIGHT | SUPPORT */
  react(postId, type) { return http.post(`/api/v1/posts/${postId}/react`, { type }) },
  /** sort: relevant (friends first) | newest | oldest */
  comments(postId, { sort = 'relevant', offset = 0, pageSize = 20 } = {}) {
    return http.get(`/api/v1/posts/${postId}/comments`, { sort, offset, pageSize })
  },

  /* ---- who may see MY activity (spec §3.4) ---- */

  activitySharing() { return http.get('/api/v1/me/privacy/activity-sharing') },
  /** Partial update: { shareActivityWith, shareLikes, shareComments, shareShares }. */
  setActivitySharing(patch) { return http.put('/api/v1/me/privacy/activity-sharing', patch) },

  /** Headline strings: { language, needsNativeReview, strings: { 'social.liked.one': '{name} liked this' } } */
  i18n(lang = 'en') { return http.get('/api/v1/feed/i18n', { lang }) },
}
