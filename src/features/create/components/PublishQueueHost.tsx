/* Mounted once above the stack: binds the upload queue to the signed-in account, and turns queue events into
   the quiet toast / notification the spec asks for. Renders nothing. */
import { requestPushPrompt } from '@/features/notifications/lib/pushPromptBus'
import React from 'react'
import { AppState } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/shared/session/AuthContext'
import { push } from '@/shared/push'
import { toast } from '@/shared/ui'
import { putCreatedPost } from '@/features/feeds/components/feedInbox'
import { publishQueue } from '../services/publishQueue'
import { draftsStore } from '../services/draftsStore'
import { setCreatedHandler } from '../services/executors'
import { failMessageKey } from '../lib/errors.ts'
import { pushBusy } from '@/shared/update/busyPort'
import { RUNNING } from '../lib/jobMachine.ts'

export function PublishQueueHost() {
  const { user } = useAuth()
  const { t: tr } = useTranslation()
  const accountId = user?.id != null ? String(user.id) : null

  /* One runner per signed-in account. Signing out (accountId → null) stops it; persisted jobs wait for their owner. */
  React.useEffect(() => { void publishQueue.bind(accountId) }, [accountId])
  /* Drafts made on another phone follow the account here (newest edit wins; throttled to once a minute). */
  React.useEffect(() => { if (accountId) void draftsStore.pull(accountId) }, [accountId])
  /* Uploading: no update prompt while a post, reel, story or chat media is going up (docs/update/BRIEF.md 4.8).
     The busy token is renewed every ten minutes so a very long upload stays covered. */
  React.useEffect(() => {
    let release: (() => void) | null = null
    const sync = () => {
      const uploading = Object.values(publishQueue.getState().jobs).some(j => (RUNNING as readonly string[]).includes(j.state))
      if (uploading && !release) release = pushBusy('upload')
      else if (!uploading && release) { release(); release = null }
    }
    sync()
    const off = publishQueue.subscribe(sync)
    const renew = setInterval(() => { if (release) { const next = pushBusy('upload'); release(); release = next } }, 10 * 60_000)
    return () => { off(); clearInterval(renew); release?.() }
  }, [])
  React.useEffect(() => { setCreatedHandler(p => putCreatedPost(p as never)); return () => setCreatedHandler(null) }, [])

  React.useEffect(() => publishQueue.onEvent(e => {
    if (e.type !== 'state') return
    const foreground = AppState.currentState === 'active'
    const job = e.job
    if (e.to === 'PUBLISHED' || e.to === 'MODERATION_PENDING') {
      requestPushPrompt('first_post')
      const text = e.to === 'PUBLISHED' ? tr('job.toast.published') : tr('job.toast.review')
      if (foreground) toast.ok(text)
      else void push.notifyGeneric({ title: tr(`job.kind.${job.kind}`), body: text, href: href(job), id: `job-${job.id}` })
    } else if (e.to === 'FAILED_RETRYABLE' || e.to === 'FAILED_FINAL' || e.to === 'REJECTED') {
      const text = tr(failMessageKey(e.to === 'REJECTED' ? 'MODERATION_NOT_APPROVED' : job.failCode))
      if (foreground) toast.warn(text)
      else void push.notifyGeneric({ title: tr(`job.kind.${job.kind}`), body: text, href: '/create/uploads', id: `job-${job.id}` })
    }
  }), [tr])

  return null
}

function href(job: { kind: string; targetId?: string | null }): string | null {
  if (!job.targetId) return '/create/uploads'
  if (job.kind === 'POST') return `/posts/${job.targetId}`
  if (job.kind === 'REEL') return `/reels/${job.targetId}`
  if (job.kind === 'STORY') return '/story/mine'
  return '/create/uploads'
}
