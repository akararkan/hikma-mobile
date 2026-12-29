/* =========================================================
   The comments panel over a reel, for a guest (the route
   /reels/comments/:postId). The reel stays behind it; the panel
   is read-only, with the "Sign up to join the conversation" row.
   Square corners; a tap on the dimmed reel closes it.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Text, Touchable } from '@/shared/ui'
import { markCommentsPanel } from '@/features/reels/components/commentsPanel'
import { STAGE } from '@/features/reels/components/skin'
import { space } from '@/shared/theme/tokens'
import { GuestComments } from '../components/GuestComments'
import { useGuestText } from '../lib/useGuestText'

const PANEL_RATIO = 0.7

export function GuestCommentsPanel({ postId }: { postId: string | null }) {
  const { t } = useGuestText()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  React.useEffect(() => { markCommentsPanel(true); return () => markCommentsPanel(false) }, [])
  const dismiss = React.useCallback(() => {
    if (router.canGoBack()) router.back()
    else router.replace('/(app)/(tabs)/reels' as Href)
  }, [router])

  return (
    <View style={StyleSheet.absoluteFill}>
      <Touchable onPress={dismiss} feedback="none" noAutoHitSlop accessibilityLabel={t('net.back')} style={[StyleSheet.absoluteFill, styles.backdrop]}>
        <View />
      </Touchable>
      <View style={[styles.panel, { height: height * PANEL_RATIO, paddingBottom: Math.max(insets.bottom, 8) }]}>
        <Text variant="headline" color={STAGE.fg} align="center" accessibilityRole="header" style={styles.title}>{t('reels.comments.title')}</Text>
        {postId ? <GuestComments postId={postId} kind="reel" stage /> : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: STAGE.glass },
  panel: { position: 'absolute', start: 0, end: 0, bottom: 0, backgroundColor: STAGE.sheet, borderRadius: 0, overflow: 'hidden' },
  title: { paddingVertical: space.md },
})
