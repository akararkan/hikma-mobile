/* =========================================================
   The persistent "you are sharing your location" banner, and
   the host that keeps the shares alive.

   Mounted ONCE in the signed-in shell (next to ChatVoiceHost),
   so the banner follows you across every screen — a sharing
   indicator that disappears when you leave the chat would be the
   opposite of the safety feature it is meant to be.

   Colour: Oxford blue plate, red Stop. Never yellow, not even
   for the "foreground only" note (it is plain text on the blue).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '@/shared/session/AuthContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space, zIndex } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { remainingLabel } from '@/features/messaging/lib/liveLocation'
import {
  resetLiveShares, startLiveShareLifecycle, stopAllShares, stopShare, useLiveShares,
} from '@/features/messaging/services/liveShare'

export function LiveShareHost() {
  const { signedIn } = useAuth()
  React.useEffect(() => {
    if (!signedIn) { resetLiveShares(); return }
    return startLiveShareLifecycle()
  }, [signedIn])
  return <LiveShareBanner />
}

export function LiveShareBanner() {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const shares = useLiveShares()
  const [now, setNow] = React.useState(() => Date.now())

  React.useEffect(() => {
    if (!shares.length) return
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [shares.length])

  if (!shares.length) return null
  const soonest = Math.min(...shares.map(s => new Date(s.endsAt).getTime()))
  const many = shares.length > 1

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { top: insets.top + space.xs }]}
      accessibilityLiveRegion="polite"
    >
      <Touchable
        onPress={() => router.push('/chat/live-locations' as any)}
        feedback="dim"
        noAutoHitSlop
        accessibilityRole="button"
        accessibilityLabel={many ? `Sharing live location in ${shares.length} chats. Open to manage.` : 'Sharing live location. Open to manage.'}
        style={[styles.plate, { backgroundColor: c.accent }]}
      >
        <Icon name="location" size={16} color={c.textOnAccent} filled />
        <View style={styles.text}>
          <Text variant="subhead" weight="600" color={c.textOnAccent} align="ui" numberOfLines={1}>
            {many ? `Sharing live location · ${shares.length} chats` : 'Sharing live location'}
          </Text>
          <Text variant="micro" color={c.textOnAccent} align="ui" numberOfLines={1} style={styles.sub}>
            {remainingLabel(soonest, now)} · updates while the app is open
          </Text>
        </View>
        <Touchable
          onPress={() => { many ? void stopAllShares() : void stopShare(shares[0].sessionId) }}
          feedback="scale"
          noAutoHitSlop
          hitSlop={6}
          accessibilityLabel={many ? 'Stop all live location sharing' : 'Stop sharing live location'}
          style={[styles.stop, { backgroundColor: c.danger }]}
        >
          <Text variant="footnote" weight="700" color={c.textOnAccent}>{many ? 'Stop all' : 'Stop'}</Text>
        </Touchable>
      </Touchable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', start: space.md, end: space.md, zIndex: zIndex.liveBanner },
  plate: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs2, paddingHorizontal: space.md},
  text: { flex: 1 },
  sub: { opacity: 0.85, marginTop: 1 },
  stop: { paddingHorizontal: space.md, paddingVertical: space.xs2},
})
