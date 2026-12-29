/* =========================================================
   The gate in front of a bubble's photos and videos.

   Not a blur, deliberately: a blurred image is still FETCHED,
   and for someone I don't follow (or a message request) the
   point is that nothing is downloaded until I choose. So the
   gate is a plate with the file's kind and size and a tap to
   open it — the bytes are never requested while it stands.

   The same plate covers "this type waits for Wi-Fi" (videos by
   default) — the label says which of the two it is.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { Icon, Text, Touchable } from '@/shared/ui'
import { fileSizeLabel } from '@/features/messaging/lib/fileDisplay'
import { decideMedia } from '@/features/messaging/lib/autoDownload'
import { useChatPrefsV2 } from '@/features/messaging/services/chatPrefsStore'
import { useFollowing, useIsMessageRequest, useNetworkKind } from '@/features/messaging/services/mediaPolicy'

/* Reveals are remembered for the session, so recycling a row does not re-hide what the user already opened. */
const revealed = new Set<string>()

export function useMediaGate(message: any, mine: boolean) {
  const prefs = useChatPrefsV2()
  const network = useNetworkKind()
  const { follows, ready } = useFollowing()
  const isRequest = useIsMessageRequest()
  const [, force] = React.useReducer(n => n + 1, 0)

  const media: any[] = message?.media || []
  const visual = media.filter(m => m.kind === 'IMAGE' || m.kind === 'VIDEO' || m.kind === 'GIF')
  const first = visual[0]
  const key = String(message?.id)
  if (!first || mine || revealed.has(key) || String(message?.id || '').startsWith('t')) {
    return { gated: false as const, reveal: () => {}, reason: null, bytes: 0, kind: 'IMAGE' as const }
  }
  /* Until my following list has loaded, an unknown sender is treated as UNKNOWN (safe side). */
  const d = decideMedia({
    kind: first.kind === 'GIF' ? 'IMAGE' : first.kind,
    network,
    prefs: prefs.autodownload,
    blurUnknown: prefs.blurUnknownMedia,
    senderKnown: ready && follows(message?.senderId),
    isRequest,
  })
  const gated = !d.download
  const reason = d.blur ? 'blur' as const : 'network' as const
  const bytes = visual.reduce((n, m) => n + (Number(m.bytes) || 0), 0)
  return {
    gated, reason, bytes, kind: first.kind === 'VIDEO' ? 'VIDEO' as const : 'IMAGE' as const,
    reveal: () => { revealed.add(key); force() },
  }
}

export function MediaGatePlate({
  kind, reason, bytes, count, width, onReveal,
}: { kind: 'IMAGE' | 'VIDEO'; reason: 'blur' | 'network' | null; bytes: number; count: number; width: number; onReveal: () => void }) {
  const t = useTheme()
  const c = t.colors
  const label = reason === 'blur'
    ? 'Tap to view'
    : `Tap to download${bytes ? ` · ${fileSizeLabel(bytes)}` : ''}`
  return (
    <Touchable
      onPress={onReveal}
      feedback="dim"
      noAutoHitSlop
      accessibilityRole="button"
      accessibilityLabel={`${kind === 'VIDEO' ? 'Video' : count > 1 ? `${count} photos` : 'Photo'}. ${label}`}
      style={[styles.plate, { width, height: Math.min(width * 0.62, 220), backgroundColor: c.surfaceSunken, borderColor: c.border }]}
    >
      <View style={[styles.coin, { backgroundColor: c.accentSoft }]}>
        <Icon name={reason === 'blur' ? 'eyeOff' : kind === 'VIDEO' ? 'play' : 'download'} size={22} color={c.accentText} />
      </View>
      <Text variant="footnote" tone="muted" align="center">{label}</Text>
      {count > 1 ? <Text variant="micro" tone="faint" align="center">{count} items</Text> : null}
    </Touchable>
  )
}

const styles = StyleSheet.create({
  plate: { alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: StyleSheet.hairlineWidth},
  coin: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
