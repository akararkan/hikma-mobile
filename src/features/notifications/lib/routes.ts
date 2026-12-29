/* =========================================================
   Tap → route (brief §9.1). Pure: takes the notification's typed target
   and returns a router href. The ROUTE NAMES are this app's own
   (src/app/(app)/…); the brief's are examples.

   The target is only ids and a type — the screen fetches the content and
   checks the viewer's rights when it opens (§3.5), and shows the calm
   "This content isn't available" screen when that fails (§9.2 #3).
   ========================================================= */
import type { NotificationType } from './catalogue.ts'

export interface NotificationTarget {
  type: NotificationType | string
  conversationId?: string | null
  messageId?: string | null
  /** post | reel | story | profile … for the content types */
  targetType?: string | null
  targetId?: string | null
  commentId?: string | null
  userId?: string | null
  username?: string | null
  storyId?: string | null
  storyAuthorId?: string | null
  jobId?: string | null
  /** More than one actor on an aggregated follow row → MY followers list (needs my id) instead of one profile. */
  actorCount?: number | null
  recipientId?: string | null
}

export type Href = { pathname: string; params?: Record<string, string> }

const enc = (v: string) => v
const withParams = (pathname: string, params: Record<string, string | null | undefined>): Href => {
  const p: Record<string, string> = {}
  for (const [k, v] of Object.entries(params)) if (v) p[k] = v
  return Object.keys(p).length ? { pathname, params: p } : { pathname }
}

const contentHref = (t: NotificationTarget, extra: Record<string, string | null | undefined> = {}): Href | null => {
  if (!t.targetId) return null
  const kind = (t.targetType || 'post').toLowerCase()
  if (kind === 'reel') return withParams(`/reels/${enc(t.targetId)}`, extra)
  if (kind === 'story') return t.storyAuthorId ? withParams(`/story/${enc(t.storyAuthorId)}`, { id: t.targetId }) : null
  return withParams(`/post/${enc(t.targetId)}`, extra)
}

/** The router href for a notification, or `null` when there is nothing to open (the row stays tappable-less). */
export function routeFor(t: NotificationTarget): Href | null {
  switch (t.type) {
    case 'chat.message':
    case 'chat.group_message':
    case 'chat.mention':
    case 'share.received':
      return t.conversationId ? withParams(`/chat/${enc(t.conversationId)}`, { m: t.messageId }) : null
    case 'chat.request':
      return { pathname: '/chat/requests' }
    case 'social.comment':
    case 'social.reply':
    case 'social.mention':
      return contentHref(t, { comment: t.commentId })
    case 'social.like':
    case 'social.tag':
    case 'content.published':
      return contentHref(t)
    case 'social.follow':
      if ((t.actorCount ?? 1) > 1 && t.recipientId) return { pathname: `/user/${enc(t.recipientId)}/followers` }
      return t.username ? { pathname: `/u/${enc(t.username)}` } : t.userId ? { pathname: `/user/${enc(t.userId)}` } : null
    case 'social.follow_accepted':
      return t.username ? { pathname: `/u/${enc(t.username)}` } : t.userId ? { pathname: `/user/${enc(t.userId)}` } : null
    case 'social.follow_request':
      return { pathname: '/settings/privacy/follow-requests' }
    case 'story.reaction':
    case 'story.mention': {
      const author = t.storyAuthorId || t.userId
      return author ? withParams(`/story/${enc(author)}`, { id: t.storyId }) : null
    }
    case 'content.review':
      return t.jobId ? withParams('/create/uploads', { job: t.jobId }) : { pathname: '/create/uploads' }
    case 'security.login':
      return { pathname: '/settings/security' }
    case 'friend.activity':
      return contentHref(t)
    case 'system.announcement':
      return { pathname: '/notifications' }
    default:
      return null
  }
}

/** The "this content isn't available" screen — a deleted / hidden / blocked target lands here, never on a blank page. */
export const UNAVAILABLE_HREF: Href = { pathname: '/content-unavailable' }

/** §9.2 #2 — a tap while signed out is parked, sign-in runs, then the target opens. */
export interface PendingTarget { href: Href; at: number }
export function parkTarget(href: Href, now: number): PendingTarget { return { href, at: now } }
/** A parked target expires (an hour is plenty): an old tap must not teleport the user on a later sign-in. */
export function takeParked(p: PendingTarget | null, now: number, ttlMs = 60 * 60 * 1000): Href | null {
  return p && now - p.at <= ttlMs ? p.href : null
}
