/* Settings — public API. Types, use cases, query keys and hooks only: screens are
   reached through the router, never imported from here (avoids import cycles). */
export * from './types'
export * from './services/useCases'
export * from './hooks/queries'

/* Pure helpers and constants that other features consume (re-exported so they
   never import this feature's HTTP driver directly). */
export { NOTIFICATION_GROUPS, REPORT_OUTCOME_LABELS, REPORT_REASONS, REPORT_TARGET_TYPES } from './services/settings.js'
