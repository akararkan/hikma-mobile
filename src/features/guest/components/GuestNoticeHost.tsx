/* =========================================================
   The one-time notice for signed-in people (docs/guest/BRIEF.md 5.2, AC20):
   "People who aren't signed in can now see your public profile and
   posts. Change this in Settings."

   <GuestNoticeHost/> lives once in the signed-in layout. The server
   says `needed` (the boot gate's onboarding answer, handed on by
   lib/guestNotice.ts: no second request). Two buttons, "Open settings"
   and "Got it"; both, and a swipe away, close it for good: the ack is
   sent (POST /me/guest-notice/ack) but a failed call never blocks the
   closing and shows nothing; the sheet simply comes back next launch.

   Not on top of the sign-up pages, not while an onboarding step is
   waiting. Square: the sheet and the buttons take the shape tokens.
   Nothing here logs.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { space } from '@/shared/theme/tokens'
import { AppSheet, Button, Text } from '@/shared/ui'
import { meApi } from '@/features/signup/api/meClient'
import { closeNotice, getNotice, noticeVisible, subscribeNotice } from '../lib/guestNotice'
import { useOwnerText } from '../lib/useOwnerText'

export function GuestNoticeHost() {
  const t = useOwnerText()
  const router = useRouter()
  const pathname = usePathname()
  const state = React.useSyncExternalStore(subscribeNotice, getNotice, getNotice)
  const visible = noticeVisible({ ...state, pathname })

  const done = (open: boolean) => {
    closeNotice()
    void meApi.ackGuestNotice().catch(() => { /* fail quiet: asked again next launch */ })
    if (open) router.push('/settings/privacy')
  }

  return (
    <AppSheet
      visible={visible}
      onClose={() => done(false)}
      title={t('notice.title')}
      detents={['fit']}
      footer={(
        <View style={{ gap: space.sm }}>
          <Button label={t('notice.open')} onPress={() => done(true)} block />
          <Button label={t('notice.gotIt')} onPress={() => done(false)} variant="ghost" block />
        </View>
      )}
    >
      <Text variant="body" align="ui">{t('notice.text')}</Text>
    </AppSheet>
  )
}
