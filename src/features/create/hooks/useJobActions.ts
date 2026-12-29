import React from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { toast, type IconName } from '@/shared/ui'
import { publishQueue } from '../services/publishQueue'
import { flow } from '../services/flow'
import { failMessageKey } from '../lib/errors.ts'
import type { JobAction } from '../lib/jobMachine.ts'
import type { PublishJob } from '../lib/jobTypes.ts'
import { jobView } from '../lib/jobView.ts'
import { useAccountId } from './usePublishQueue'

export interface JobActionItem { action: JobAction; label: string; icon: IconName; onPress: () => void; tone?: 'danger' }

const ICON: Record<JobAction, IconName> = {
  continue: 'edit', delete: 'trash', cancel: 'close', pause: 'pause', resume: 'play', retry: 'refresh',
  view: 'forward', fix: 'crop', seeReason: 'info', appeal: 'flag',
}

/** Labeled actions for one job, wired to the queue. */
export function useJobActions(job: PublishJob): JobActionItem[] {
  const { t: tr } = useTranslation()
  const router = useRouter()
  const accountId = useAccountId()
  const view = jobView(job)
  const actionKey = view.actions.join(',')

  return React.useMemo(() => view.actions.map(action => {
    const onPress = () => {
      switch (action) {
        case 'pause': return publishQueue.pause(job.id)
        case 'resume': return publishQueue.resume(job.id)
        case 'cancel': return publishQueue.cancel(job.id)
        case 'retry': return publishQueue.retry(job.id)
        case 'delete': return publishQueue.dismiss(job.id)
        case 'view': {
          const id = job.targetId
          if (job.kind === 'POST' && id) router.push(`/posts/${id}` as never)
          else if (job.kind === 'REEL' && id) router.push(`/reels/${id}` as never)
          else if (job.kind === 'STORY') router.push('/story/mine' as never)
          return
        }
        case 'fix': {
          /* "Fix" (for example Trim): the job comes back as an editable draft with its media and caption. */
          const reopened = publishQueue.reopen(job.id)
          if (reopened && accountId && flow.reopenFromJob(accountId, reopened)) {
            publishQueue.dismiss(job.id)
            router.push('/create/post/edit' as never)
          }
          return
        }
        /* "Ask for a review" (text moderation v2): the decision is listed, with the button, in Settings > Safety. */
        case 'appeal': return router.push('/settings/safety/decisions' as never)
        case 'seeReason': return toast.info(tr(failMessageKey(job.state === 'REJECTED' ? 'MODERATION_NOT_APPROVED' : job.failCode)))
        default: return undefined
      }
    }
    return { action, label: tr(`job.action.${action === 'delete' ? 'dismiss' : action}`), icon: ICON[action], onPress, tone: action === 'delete' || action === 'cancel' ? 'danger' as const : undefined }
  }), [actionKey, job.id, job.targetId, job.state, job.failCode, job.kind, accountId, router, tr]) // eslint-disable-line react-hooks/exhaustive-deps -- `view.actions` is derived from state/canAppeal, which `actionKey` + `job.state` already cover
}
