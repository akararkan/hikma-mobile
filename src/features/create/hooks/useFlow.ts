import React from 'react'
import { flow, type FlowState } from '../services/flow'
import { draftsStore } from '../services/draftsStore'
import type { Draft } from '../lib/drafts.ts'
import { useAccountId } from './usePublishQueue'

export function useFlow(): FlowState {
  return React.useSyncExternalStore(flow.subscribe, flow.get, flow.get)
}

/** The signed-in account's saved drafts, newest first. */
export function useDrafts(): Draft[] {
  const accountId = useAccountId()
  const [, bump] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => draftsStore.subscribe(bump), [])
  return accountId ? draftsStore.list(accountId) : []
}
