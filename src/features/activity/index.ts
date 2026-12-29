/* =========================================================
   Activity — public API. Contract types, DI use cases, query
   keys and hooks. Screens are deliberately NOT exported here.
   ========================================================= */
export * from './types'

export {
  CLEAR_CAP, loadActivityPage, classifyLiveRow, removeActivity, clearActivity, groupByDay,
  type ActivityFilters, type ActivityPage, type LiveDecision, type ClearResult,
} from './services/useCases'

export {
  activityKeys, useActivityHistory, useRemoveActivity, useClearActivity, prependActivityInCache,
} from './hooks/queries'
