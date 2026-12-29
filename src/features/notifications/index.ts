/* =========================================================
   Notifications (+ mentions) — public API. Contract types, DI
   use cases, query keys and hooks. Components and screens are
   deliberately NOT exported here.
   ========================================================= */
export * from './types'

export {
  NOTIFICATION_CATEGORIES, loadInbox, loadCategoryCounts, loadMoreInbox,
  tallyUnread, withRead, upsertLive, applyReadEvent, applyDeletedEvent,
  markNotificationRead, markManyRead, markAllRead, markCategoryRead, loadMentionsPage,
  type InboxSnapshot, type MarkReadOutcome, type MentionsPage,
} from './services/useCases'

export {
  notificationKeys, useNotificationInbox, useNotificationUnreadCount, useCategoryUnreadCount, useMentions,
  useMarkNotificationRead, useMarkAllNotificationsRead, useDeleteNotification, upsertNotificationInCache,
  type InboxFilters,
} from './hooks/queries'

/* Pure helpers and constants that other features consume (re-exported so they
   never import this feature's HTTP driver directly). */
export { moderationKindOf } from './services/notifications.js'
