/* =========================================================
   Messaging — public API. Contract types, DI use cases, query
   keys and hooks. Components and screens are deliberately NOT
   exported here (they import from the feature, not the reverse).
   ========================================================= */
export * from './types'

export {
  createOptimisticMessage, toSendInput, sendMessage, retrySend,
  mergeMessages, reconcileSent, markSendFailed, highWaterOf,
  loadHistoryPage, syncGap, markConversationRead,
  type SendDraft, type SendHooks, type PendingMessage, type HistoryPage,
} from './services/useCases'

export {
  chatKeys, useChatInbox, useArchivedConversations, useConversation, useMessages, useChatUnreadCount,
  useMessageRequests, useMessageRequestCount, useChatPrivacySettings, useConversationMembers, useStarredMessages,
  useSendMessage, useMarkConversationRead, useReactToMessage, useToggleStar, usePinConversation,
  upsertMessageInCache, type SendVars,
} from './hooks/queries'
