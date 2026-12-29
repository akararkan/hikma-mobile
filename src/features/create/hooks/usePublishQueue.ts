import React from 'react'
import { useAuth } from '@/shared/session/AuthContext'
import { publishQueue } from '../services/publishQueue'
import { jobsFor, trackerJobs } from '../lib/queueReducer.ts'
import type { PublishJob, QueueState } from '../lib/jobTypes.ts'

/** The live queue state (re-renders on every change). */
export function usePublishQueueState(): QueueState {
  return React.useSyncExternalStore(publishQueue.subscribe, publishQueue.getState, publishQueue.getState)
}

export function useAccountId(): string | null {
  const { user } = useAuth()
  return user?.id != null ? String(user.id) : null
}

/** Every job of the signed-in account, oldest first. */
export function useJobs(): PublishJob[] {
  const state = usePublishQueueState()
  const accountId = useAccountId()
  return React.useMemo(() => (accountId ? jobsFor(state, accountId) : []), [state, accountId])
}

/** The feed tracker's view: needs-attention first, at most `max`, then "+N more". */
export function useTracker(max = 3) {
  const state = usePublishQueueState()
  const accountId = useAccountId()
  const [tick, setTick] = React.useState(0)
  // a just-published job leaves the tracker a few seconds later without any other state change
  React.useEffect(() => {
    const id = setInterval(() => setTick(n => n + 1), 4000)
    return () => clearInterval(id)
  }, [])
  return React.useMemo(
    () => (accountId ? trackerJobs(state, accountId, max) : { shown: [], extra: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` only re-evaluates the time-based "just published" window
    [state, accountId, max, tick],
  )
}

export function useJob(id: string | null | undefined): PublishJob | undefined {
  const state = usePublishQueueState()
  return id ? state.jobs[id] : undefined
}
