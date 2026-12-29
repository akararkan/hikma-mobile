/* =========================================================
   The voice DRAFT bar — what a stopped recording looks like
   before it is sent (spec §3.1 "preview bar"): listen, delete,
   re-record, send.

   It is also what comes back after the app was killed, the
   microphone was taken by a call, or the 15-minute limit hit:
   the take is never lost, the user decides.

   Preview playback uses its own short-lived player so it never
   fights the shared chat voice host; it stops when the bar goes.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useAudioPlayer, useAudioPlayerStatus } from '@/shared/device/audio'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { durationLabel } from '@/features/messaging/components/format'
import { decodeWaveform } from '@/features/messaging/lib/waveform'
import type { VoiceDraft } from '@/features/messaging/services/voiceDraft'

const BARS = 32

export function VoiceDraftBar({
  draft, onDelete, onRerecord, onSend, sending, allowViewOnce,
}: {
  draft: Pick<VoiceDraft, 'uri' | 'durationMs' | 'waveform' | 'silent'>
  onDelete: () => void
  onRerecord: () => void
  onSend: (opts?: { viewOnce?: boolean }) => void
  sending?: boolean
  /** Offer "View once" (not in message requests or saved messages — the server refuses those). */
  allowViewOnce?: boolean
}) {
  const t = useTheme()
  const c = t.colors
  const [viewOnce, setViewOnce] = React.useState(false)
  const player = useAudioPlayer({ uri: draft.uri }, { updateInterval: 200 })
  const status = useAudioPlayerStatus(player)
  const bars = React.useMemo(() => decodeWaveform(draft.waveform, BARS) ?? Array(BARS).fill(0.3), [draft.waveform])

  React.useEffect(() => () => { try { player.pause() } catch { /* released */ } }, [player])

  const total = Math.max(0.1, (status.duration || draft.durationMs / 1000))
  const progress = Math.min(1, (status.currentTime || 0) / total)
  const toggle = () => {
    try {
      if (status.playing) player.pause()
      else {
        if (status.didJustFinish || (status.currentTime || 0) >= total - 0.2) void player.seekTo(0)
        player.play()
      }
    } catch { /* released */ }
  }

  return (
    <View style={[styles.wrap, { backgroundColor: c.surface, borderTopColor: c.separator }]}>
      {draft.silent ? (
        <View style={[styles.silent, { backgroundColor: c.dangerSoft }]} accessibilityLiveRegion="polite">
          <Icon name="micOff" size={14} color={c.danger} />
          <Text variant="caption" tone="danger" align="auto" style={styles.grow}>No sound recorded. Try again?</Text>
        </View>
      ) : null}
      {allowViewOnce && viewOnce ? (
        <Text variant="micro" tone="muted" align="auto" accessibilityLiveRegion="polite">
          View once — it disappears after it’s opened. Screenshots can’t be prevented.
        </Text>
      ) : null}
      <View style={styles.row}>
        <Touchable onPress={onDelete} feedback="dim" noAutoHitSlop accessibilityLabel="Delete recording" style={styles.btn}>
          <Icon name="trash" size={20} color={c.danger} />
        </Touchable>

        <Touchable
          onPress={toggle}
          feedback="scale"
          noAutoHitSlop
          accessibilityLabel={status.playing ? 'Pause preview' : 'Play preview'}
          style={[styles.play, { backgroundColor: c.accentSoft }]}
        >
          <Icon name={status.playing ? 'pause' : 'play'} size={18} color={c.accentText} filled />
        </Touchable>

        <View
          style={styles.bars}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Voice message preview, ${durationLabel(draft.durationMs)}`}
        >
          {bars.map((v, i) => (
            <View
              key={i}
              style={{
                flex: 1, height: `${Math.round(Math.max(0.12, v) * 100)}%`,
                backgroundColor: i / BARS <= progress ? c.accent : c.textFaint,
              }}
            />
          ))}
        </View>

        <Text variant="footnote" tone="muted" align="ui" style={styles.time}>
          {durationLabel(status.playing ? (status.currentTime || 0) * 1000 : draft.durationMs)}
        </Text>

        <Touchable onPress={onRerecord} feedback="dim" noAutoHitSlop accessibilityLabel="Record again" style={styles.btn}>
          <Icon name="refresh" size={20} color={c.accentInk} />
        </Touchable>
        {allowViewOnce ? (
          <Touchable
            onPress={() => setViewOnce(v => !v)}
            feedback="dim"
            noAutoHitSlop
            accessibilityRole="switch"
            accessibilityState={{ checked: viewOnce }}
            accessibilityLabel="View once"
            accessibilityHint="It disappears after it’s opened. Screenshots can’t be prevented."
            style={[styles.once, { borderColor: viewOnce ? c.accent : c.border, backgroundColor: viewOnce ? c.accentSoft : 'transparent' }]}
          >
            <Text variant="micro" color={viewOnce ? c.accentText : c.textMuted} align="center">1</Text>
          </Touchable>
        ) : null}
        <Touchable
          onPress={() => onSend(viewOnce ? { viewOnce: true } : undefined)}
          disabled={sending}
          feedback="scale"
          noAutoHitSlop
          hitSlop={4}
          accessibilityLabel="Send voice message"
          style={[styles.send, { backgroundColor: c.accent }]}
        >
          <Icon name="send" size={17} color={c.textOnAccent} filled />
        </Touchable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.md2, paddingVertical: space.xs2, gap: space.xs2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, minHeight: 44 },
  btn: { padding: space.xs2 },
  play: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 1.5, height: 24 },
  time: { minWidth: 38 },
  send: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  once: { width: 28, height: 28, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  silent: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, padding: space.sm},
  grow: { flexShrink: 1 },
})
