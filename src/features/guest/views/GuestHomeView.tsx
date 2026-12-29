/* =========================================================
   Home for a guest (docs/guest/BRIEF.md 4.1): popular public
   posts in the normal post card. No Following tab, no story tray,
   no composer row. The title says what it is.
   ========================================================= */
import React from 'react'
import { api } from '@/shared/api'
import { Header, Screen } from '@/shared/ui'
import { GuestPostList } from '../components/GuestPostList'
import { useGuestPages } from '../hooks/useGuestPages'
import { openGuestSettings } from '../lib/gateBus'
import { useGuestText } from '../lib/useGuestText'
import type { GuestPost } from '../types'

export function GuestHomeView() {
  const { t } = useGuestText()
  const pages = useGuestPages<GuestPost>(cursor => api.guest.posts({ cursor }), p => p.id)
  return (
    <Screen background="plain">
      <Header title={t('home.title')} actions={[{ icon: 'settings', onPress: openGuestSettings, label: t('settings.open') }]} />
      <GuestPostList pages={pages} empty={{ title: t('home.empty.title'), message: t('home.empty.body') }} />
    </Screen>
  )
}
