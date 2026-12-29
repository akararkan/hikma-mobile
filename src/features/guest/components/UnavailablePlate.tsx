/* =========================================================
   "This content isn't available" (docs/guest/BRIEF.md 4.7).

   ONE state and ONE text for hidden, removed, private and never
   existed: the server answers one 404, and nothing here can tell
   a person which it was. The button leads to Reels.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { Button, Icon, Text } from '@/shared/ui'
import { space } from '@/shared/theme/tokens'
import { STAGE } from '@/features/reels/components/skin'
import { useGuestText } from '../lib/useGuestText'

export function UnavailablePlate({ dark = false }: { dark?: boolean }) {
  const { t } = useGuestText()
  const router = useRouter()
  const fg = dark ? STAGE.fg : undefined
  return (
    <View style={styles.wrap} accessibilityRole="alert">
      <Icon name="videoOff" size={38} color={dark ? STAGE.fgFaint : undefined} />
      <Text variant="title3" align="center" color={fg} style={styles.title}>{t('unavailable.title')}</Text>
      <Text variant="callout" tone={dark ? undefined : 'secondary'} color={dark ? STAGE.fgMuted : undefined} align="center" style={styles.body}>{t('unavailable.body')}</Text>
      <Button label={t('unavailable.cta')} onPress={() => router.replace('/(app)/(tabs)/reels' as Href)} variant={dark ? 'onDark' : 'primary'} size="lg" style={styles.cta} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  title: { marginTop: space.md2 },
  body: { marginTop: space.xs, maxWidth: 320 },
  cta: { marginTop: space.xl },
})
