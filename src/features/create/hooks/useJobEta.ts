import React from 'react'
import { publishQueue } from '../services/publishQueue'
import type { EtaLabel } from '../lib/progress.ts'
import type { PublishJob } from '../lib/jobTypes.ts'

/** Smoothed ETA for an uploading job (EMA of throughput; hidden for the first 3 s) — computed in the queue service. */
export function useJobEta(job: PublishJob): EtaLabel | null {
  const get = React.useCallback(() => publishQueue.etaOf(job.id), [job.id])
  return React.useSyncExternalStore(publishQueue.subscribe, get, get)
}
