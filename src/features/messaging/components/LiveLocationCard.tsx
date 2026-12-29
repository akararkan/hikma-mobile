/* =========================================================
   A live location, as the RECEIVER sees it.

   A live message carries no coordinates — only the session
   handle. This card fetches the latest position when it mounts
   and again every ~30 s while it stays mounted (that call also
   registers the viewer as a watcher, so the server pushes
   `live_location.update` to them), and ages the value itself
   between fetches: "Updated 12 s ago" → grey "Updated 3 min ago"
   → "Location unavailable". On `live_location.ended` it turns
   into "Live location ended".

   No map SDK: the card shows the coordinates and hands them to
   the platform's maps app (a geo:/maps link — no permission, no
   SDK). The viewer's own location is never read.
   ========================================================= */
import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import * as Clipboard from '@/shared/device/clipboard'
import * as Linking from '@/shared/device/linking'
import { useChatEvents } from '@/shared/realtime/RealtimeContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, LiveTag, Text, Touchable, toast } from '@/shared/ui'
import {
  agoLabel, endedText, formatCoords, freshnessAt, mapsUrl, remainingLabel,
} from '@/features/messaging/lib/liveLocation'
import { stopShare } from '@/features/messaging/services/liveShare'
import type { LiveLocationView } from '@/features/messaging/types/chatPlus'

const REFRESH_MS = 30_000

export function LiveLocationCard({
  sessionId, endsAt, mine, fg, fgMuted, width,
}: { sessionId: string; endsAt?: string | null; mine: boolean; fg: string; fgMuted: string; width: number }) {
  const t = useTheme()
  const [view, setView] = React.useState<LiveLocationView | null>(null)
  const [gone, setGone] = React.useState(false)
  const [now, setNow] = React.useState(() => Date.now())

  const load = React.useCallback(async () => {
    try { setView(await api.chatPlus.locations.get(sessionId)) }
    catch (e: any) { if (e?.status === 404 || e?.status === 403 || e?.status === 410) setGone(true) }
  }, [sessionId])

  /* Fetch on mount and every 30 s while on screen. The recycled list unmounts off-screen rows, which is exactly
     right: a viewer who scrolled away is no longer "watching". */
  React.useEffect(() => {
    const first = setTimeout(() => void load(), 0)             // not a synchronous setState inside the effect body
    const poll = setInterval(() => void load(), REFRESH_MS)
    const clock = setInterval(() => setNow(Date.now()), 5000)
    return () => { clearTimeout(first); clearInterval(poll); clearInterval(clock) }
  }, [load])

  useChatEvents((e: any) => {
    const lv: LiveLocationView | undefined = e?.liveLocation
    if (!lv || String(lv.sessionId) !== String(sessionId)) return
    if (e.type === 'live_location.update') setView(prev => ({ ...(prev ?? lv), ...lv }))
    else if (e.type === 'live_location.ended') setView(prev => ({ ...(prev ?? lv), ...lv, position: null }))
  })

  const state = view?.state ?? 'ACTIVE'
  const ended = state !== 'ACTIVE' || gone || (endsAt ? new Date(endsAt).getTime() <= now && !view : false)
  const pos = view?.position ?? null
  const fresh = pos ? freshnessAt(new Date(pos.updatedAt).getTime(), now) : null
  const grey = ended || fresh === 'STALE' || fresh === 'UNAVAILABLE'

  const open = () => {
    if (!pos) return
    Linking.openURL(mapsUrl(pos.latitude, pos.longitude, undefined, Platform.OS)).catch(() => toast.warn('Could not open Maps.'))
  }
  const copy = async () => {
    if (!pos) return
    await Clipboard.setStringAsync(formatCoords(pos.latitude, pos.longitude, 6))
    toast.ok('Coordinates copied')
  }

  const status = ended
    ? endedText(state === 'ACTIVE' ? 'EXPIRED' : state)
    : !pos ? 'Waiting for the first update…'
    : fresh === 'UNAVAILABLE' ? 'Location unavailable'
    : agoLabel(new Date(pos.updatedAt).getTime(), now)

  return (
    <View style={{ width }}>
      <View style={[styles.plate, { backgroundColor: t.colors.surfaceSunken, borderColor: t.colors.border, opacity: grey ? 0.8 : 1 }]}>
        <Icon name="location" size={28} color={grey ? t.colors.textFaint : t.colors.accent} filled />
        {!ended ? <LiveTag style={styles.tag} /> : null}
      </View>

      <Text variant="subhead" color={fg} align="auto" style={{ marginTop: space.sm }}>
        {ended ? 'Live location' : mine ? 'You’re sharing live location' : 'Live location'}
      </Text>
      <Text variant="footnote" color={grey ? fgMuted : fg} align="ui" accessibilityLiveRegion="polite">{status}</Text>
      {!ended && view ? (
        <Text variant="micro" color={fgMuted} align="ui">{remainingLabel(new Date(view.endsAt).getTime(), now)}</Text>
      ) : null}
      {pos && !ended && fresh !== 'UNAVAILABLE' ? (
        <Text variant="micro" color={fgMuted} align="ui" selectable>
          {formatCoords(pos.latitude, pos.longitude)}{view?.approximate ? ' · approximate' : ''}
        </Text>
      ) : null}

      <View style={styles.actions}>
        {pos && !ended && fresh !== 'UNAVAILABLE' ? (
          <>
            <Touchable onPress={open} feedback="dim" noAutoHitSlop accessibilityLabel="Open in maps">
              <Text variant="footnote" color={t.colors.accentInk} align="ui">Open in maps</Text>
            </Touchable>
            <Touchable onPress={() => void copy()} feedback="dim" noAutoHitSlop accessibilityLabel="Copy coordinates">
              <Text variant="footnote" color={t.colors.accentInk} align="ui">Copy coordinates</Text>
            </Touchable>
          </>
        ) : null}
        {mine && !ended ? (
          <Touchable onPress={() => void stopShare(sessionId)} feedback="dim" noAutoHitSlop accessibilityLabel="Stop sharing">
            <Text variant="footnote" color={t.colors.danger} align="ui" weight="600">Stop sharing</Text>
          </Touchable>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  plate: { height: 84, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  tag: { position: 'absolute', top: 6, start: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.xs2 },
})
