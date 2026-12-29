/* =========================================================
   Notification catalogue (brief §3.2 / §5.1) — the product-editable table.
   Priorities, default push, settings group, filter chip. The SERVER decides
   whether to send (§3.3); the client uses this table for settings screens,
   inbox filters, routing and the foreground banner rule.
   ========================================================= */

export type Priority = 'P0' | 'P1' | 'P2' | 'P3'

export type NotificationType =
  | 'chat.message' | 'chat.group_message' | 'chat.mention' | 'chat.request'
  | 'social.comment' | 'social.reply' | 'social.mention' | 'social.like' | 'social.follow'
  | 'social.follow_request' | 'social.follow_accepted' | 'social.tag'
  | 'story.reaction' | 'story.mention'
  | 'share.received'
  | 'content.published' | 'content.review'
  | 'friend.activity' | 'security.login' | 'system.announcement'

export type SettingsGroup =
  | 'messages' | 'comments' | 'mentions' | 'likes' | 'followers' | 'stories'
  | 'shares' | 'uploads' | 'suggestions' | 'security'

export type InboxFilter = 'all' | 'interactions' | 'followers' | 'shares' | 'uploads'

export interface CatalogueEntry {
  type: NotificationType
  priority: Priority
  /** Default for PUSH (inbox defaults are in GROUPS below). */
  defaultPush: 'on' | 'off' | 'quiet'
  group: SettingsGroup
  filter: Exclude<InboxFilter, 'all'> | null
  /** Aggregated rows show up to 3 avatars + a count. */
  aggregates: boolean
}

const E = (type: NotificationType, priority: Priority, defaultPush: CatalogueEntry['defaultPush'], group: SettingsGroup,
  filter: CatalogueEntry['filter'], aggregates = false): CatalogueEntry => ({ type, priority, defaultPush, group, filter, aggregates })

export const CATALOGUE: Readonly<Record<NotificationType, CatalogueEntry>> = {
  'chat.message': E('chat.message', 'P0', 'on', 'messages', null),
  'chat.group_message': E('chat.group_message', 'P0', 'on', 'messages', null),
  'chat.mention': E('chat.mention', 'P0', 'on', 'messages', null),
  'chat.request': E('chat.request', 'P1', 'on', 'messages', null),
  'social.comment': E('social.comment', 'P1', 'on', 'comments', 'interactions'),
  'social.reply': E('social.reply', 'P1', 'on', 'comments', 'interactions'),
  'social.mention': E('social.mention', 'P1', 'on', 'mentions', 'interactions'),
  'social.like': E('social.like', 'P2', 'off', 'likes', 'interactions', true),
  'social.follow': E('social.follow', 'P1', 'on', 'followers', 'followers', true),
  'social.follow_request': E('social.follow_request', 'P1', 'on', 'followers', 'followers'),
  'social.follow_accepted': E('social.follow_accepted', 'P1', 'on', 'followers', 'followers'),
  'social.tag': E('social.tag', 'P1', 'on', 'mentions', 'interactions'),
  'story.reaction': E('story.reaction', 'P1', 'on', 'stories', 'interactions'),
  'story.mention': E('story.mention', 'P1', 'on', 'mentions', 'interactions'),
  'share.received': E('share.received', 'P1', 'on', 'shares', 'shares'),
  'content.published': E('content.published', 'P1', 'quiet', 'uploads', 'uploads'),
  'content.review': E('content.review', 'P0', 'on', 'uploads', 'uploads'),
  'friend.activity': E('friend.activity', 'P3', 'off', 'suggestions', null),
  'security.login': E('security.login', 'P0', 'on', 'security', null),
  'system.announcement': E('system.announcement', 'P3', 'off', 'suggestions', null),
}

export const isKnownType = (t: unknown): t is NotificationType => typeof t === 'string' && t in CATALOGUE

/** §5.1 — settings groups, in display order, with push/inbox defaults and whether the user may switch them off. */
export interface GroupDefaults { group: SettingsGroup; push: boolean; inbox: boolean; locked: boolean; types: NotificationType[] }

export const GROUPS: readonly GroupDefaults[] = [
  { group: 'messages', push: true, inbox: true, locked: false, types: ['chat.message', 'chat.group_message', 'chat.mention', 'chat.request'] },
  { group: 'comments', push: true, inbox: true, locked: false, types: ['social.comment', 'social.reply'] },
  { group: 'mentions', push: true, inbox: true, locked: false, types: ['social.mention', 'social.tag', 'story.mention'] },
  { group: 'likes', push: false, inbox: true, locked: false, types: ['social.like'] },
  { group: 'followers', push: true, inbox: true, locked: false, types: ['social.follow', 'social.follow_request', 'social.follow_accepted'] },
  { group: 'stories', push: true, inbox: true, locked: false, types: ['story.reaction'] },
  { group: 'shares', push: true, inbox: true, locked: false, types: ['share.received'] },
  { group: 'uploads', push: true, inbox: true, locked: false, types: ['content.published', 'content.review'] },
  { group: 'suggestions', push: false, inbox: false, locked: false, types: ['friend.activity', 'system.announcement'] },
  { group: 'security', push: true, inbox: true, locked: true, types: ['security.login'] },
]

export const priorityOf = (type: string): Priority => (isKnownType(type) ? CATALOGUE[type].priority : 'P2')

/** Foreground in-app banner (§9.2 #7): P0 and P1 only, and not when the user is already on the relevant screen. */
export function shouldShowForegroundBanner(type: string, onRelevantScreen: boolean): boolean {
  if (onRelevantScreen) return false
  const p = priorityOf(type)
  return p === 'P0' || p === 'P1'
}

/** Inbox filter chip a type belongs to (null = only under "All"). */
export const filterOf = (type: string): CatalogueEntry['filter'] => (isKnownType(type) ? CATALOGUE[type].filter : null)

/** Can the user switch this group off (§5.1: Security is locked on)? */
export const isGroupLocked = (group: SettingsGroup): boolean => GROUPS.find(g => g.group === group)?.locked === true
