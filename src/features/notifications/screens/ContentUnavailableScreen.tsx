/* =========================================================
   "This content isn't available" (brief §9.2 #3, §12.2) — the ONE calm
   destination for a tap or a link whose target was deleted, hidden, made
   private, blocked or not approved. Never a blank screen, never a crash,
   and it says nothing about WHY (no title / image / author leak).
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Header, Icon, Screen, Text } from '@/shared/ui'

export default function ContentUnavailableScreen() {
  const { t } = useTranslation()
  const th = useTheme()
  const router = useRouter()
  /* §9.2 #6 — back from a deep-linked screen goes to the notifications inbox or the home feed, never out of the app. */
  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/notifications' as any) }
  return (
    <Screen>
      <Header back={back} title="" />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: th.colors.accentSoft }}>
          <Icon name="lock" size={30} color={th.colors.accentInk} />
        </View>
        <Text variant="title3" align="center" accessibilityRole="header">{t('notif.unavailable.title')}</Text>
        <Text variant="body" tone="muted" align="center">{t('notif.unavailable.body')}</Text>
        <Button label={t('notif.unavailable.back')} onPress={back} />
      </View>
    </Screen>
  )
}
