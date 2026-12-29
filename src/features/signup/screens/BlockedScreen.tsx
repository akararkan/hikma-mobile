/* =========================================================
   The neutral stop: "You can't create an account yet."

   Shown after the server refuses the age (or a 24-hour block is still
   running for this number or phone). It says no more than that: no date,
   no age, no reason, no countdown, and no way to go back and change an
   answer. The only exit is the sign-in screen. Nothing about this person
   is kept: the sign-up memory was already wiped.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, ScreenFooter, Text } from '@/shared/ui'
import { useSignupText } from '../lib/useSignupText'

export default function BlockedScreen() {
  const t = useTheme()
  const router = useRouter()
  const { t: tr } = useSignupText()
  return (
    <View style={[styles.fill, { backgroundColor: t.colors.bg }]}>
      <View style={styles.body} accessibilityLiveRegion="polite">
        <Icon name="lock" size={40} color={t.colors.textMuted} />
        <Text variant="title1" align="center" accessibilityRole="header">{tr('signup.blocked.title')}</Text>
        <Text variant="callout" tone="muted" align="center">{tr('signup.blocked.body')}</Text>
      </View>
      <ScreenFooter background={t.colors.bg}>
        <View style={styles.column}>
          <Button label={tr('signup.close')} onPress={() => router.replace('/(auth)/sign-in' as Href)} variant="primary" size="lg" block />
        </View>
      </ScreenFooter>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xxl },
  column: { width: '100%', maxWidth: 420, alignSelf: 'center', paddingHorizontal: space.xxl, paddingBottom: space.md },
})
