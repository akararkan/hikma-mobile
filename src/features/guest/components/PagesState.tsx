/* =========================================================
   What a public list shows when it has no rows (guest screens
   other than Reels): loading, no connection, slow down, failed,
   "not available" (one plate for every hidden reason), or empty.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { EmptyState, Spinner } from '@/shared/ui'
import type { PagesState } from '../hooks/useGuestPages'
import { useGuestText } from '../lib/useGuestText'
import { UnavailablePlate } from './UnavailablePlate'

export function PagesNotice({ state, retryAfterSec, onRetry, empty }: {
  state: PagesState
  retryAfterSec?: number
  onRetry: () => void
  /** What an honestly empty list says. */
  empty: { title: string; message?: string }
}) {
  const { t } = useGuestText()
  if (state === 'loading') return <View style={{ paddingVertical: 48 }}><Spinner size="large" /></View>
  if (state === 'not_available') return <UnavailablePlate />
  if (state === 'offline') return <EmptyState icon="offline" title={t('net.offline.title')} message={t('net.offline.body')} actionLabel={t('net.retry')} onAction={onRetry} />
  if (state === 'rate_limited') return <EmptyState icon="clock" title={t('net.wait', { seconds: retryAfterSec ?? 10 })} actionLabel={t('net.retry')} onAction={onRetry} />
  if (state === 'failed') return <EmptyState icon="warning" title={t('net.failed.title')} message={t('net.failed.body')} actionLabel={t('net.retry')} onAction={onRetry} />
  return <EmptyState title={empty.title} message={empty.message} />
}
