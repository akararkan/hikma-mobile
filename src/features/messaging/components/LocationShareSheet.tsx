/* =========================================================
   Share location: one pin, or live for 15 min / 1 h / 8 h.

   There is no map SDK in this build (react-native-maps and
   MapLibre are not installed), so the sheet shows what a map
   would have: the coordinates, an accuracy readout and the
   unmistakable promise of who will see it and until when. A
   place can be chosen by NAME through the device geocoder
   instead of by dragging a pin — the honest fallback the spec
   asks for when GPS is unavailable or denied.

   Permission states handled (spec §6.3): not asked (explain
   first), denied once (explain what is lost), denied for good
   (open Settings), approximate only (labelled as such), GPS off
   (ask to turn it on), poor accuracy (> 100 m, warned before
   sending). Live location needs a chat that is not a message
   request and a group of ≤ 50 people — both refused with words,
   not a dead button.

   Blue and red only. No yellow in any state.
   ========================================================= */
import React from 'react'
import { Linking, Platform, StyleSheet, View } from 'react-native'
import { api, codeOf } from '@/shared/api'
import * as Location from '@/shared/device/location'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Callout, Chip, Field, Icon, Sheet, Text, Touchable, toast } from '@/shared/ui'
import {
  DEFAULT_LIVE_SECONDS, LIVE_DURATIONS, accuracyLabel, formatCoords, isPoorAccuracy, roundApprox, shareConfirmation,
} from '@/features/messaging/lib/liveLocation'
import { chatError } from '@/features/messaging/services/chatErrors'
import { adoptShare } from '@/features/messaging/services/liveShare'

export interface StaticLocation {
  latitude: number
  longitude: number
  accuracyMeters?: number | null
  approximate?: boolean
  mocked?: boolean
  name?: string
  address?: string
  caption?: string
}

type Perm = 'checking' | 'explain' | 'granted' | 'denied' | 'blocked' | 'servicesOff'
interface Fix { latitude: number; longitude: number; accuracy: number | null; mocked: boolean; approximate: boolean; name?: string; address?: string }

const LIVE_GROUP_MAX = 50

export function LocationShareSheet({
  visible, onClose, conversationId, audience, memberCount = 2, isGroup = false, isRequest = false, isSaved = false, onSendStatic,
}: {
  visible: boolean
  onClose: () => void
  conversationId: string
  /** Who sees it, in words: a person's name, or the group's. */
  audience: string
  memberCount?: number
  isGroup?: boolean
  /** Still a message request: live location is not available there. */
  isRequest?: boolean
  /** The private saved-messages chat: live location is refused there (403 LIVE_LOCATION_NOT_ALLOWED). */
  isSaved?: boolean
  onSendStatic: (loc: StaticLocation) => Promise<void> | void
}) {
  const t = useTheme()
  const c = t.colors
  const [perm, setPerm] = React.useState<Perm>('checking')
  const [fix, setFix] = React.useState<Fix | null>(null)
  const [mode, setMode] = React.useState<'current' | 'live'>('current')
  const [seconds, setSeconds] = React.useState<number>(DEFAULT_LIVE_SECONDS)
  const [approx, setApprox] = React.useState(false)
  const [caption, setCaption] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState<Fix[]>([])
  const [searching, setSearching] = React.useState(false)
  const [fixError, setFixError] = React.useState<string | null>(null)

  const liveBlocked = isRequest
    ? 'Live location is only available in chats you have accepted.'
    : isSaved
      ? 'Live location isn’t available in Saved messages — nobody else would see it.'
    : isGroup && memberCount > LIVE_GROUP_MAX
      ? 'Live location is not available in groups this large.'
      : null

  const readFix = React.useCallback(async () => {
    setFixError(null)
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      const acc = loc.coords.accuracy ?? null
      const perm = await Location.getForegroundPermissionsAsync()
      /* Android reports coarse-only grants; iOS "approximate" arrives as a kilometre-wide accuracy. */
      const coarse = (perm as any)?.android?.accuracy === 'coarse' || (typeof acc === 'number' && acc > 1000)
      setFix({
        latitude: loc.coords.latitude, longitude: loc.coords.longitude, accuracy: acc,
        mocked: (loc as any).mocked === true, approximate: coarse,
      })
      if (coarse) setApprox(true)
    } catch {
      setFix(null)
      setFixError('Your position could not be read. Check that Location is on, then try again.')
    }
  }, [])

  const check = React.useCallback(async () => {
    setPerm('checking')
    try {
      if (!(await Location.hasServicesEnabledAsync())) { setPerm('servicesOff'); return }
      const p = await Location.getForegroundPermissionsAsync()
      if (p.granted) { setPerm('granted'); await readFix(); return }
      setPerm(p.canAskAgain ? (p.status === 'denied' ? 'denied' : 'explain') : 'blocked')
    } catch { setPerm('denied') }
  }, [readFix])

  /* Every open starts clean — reset while rendering (derived-state idiom), then ask the system about permission. */
  const [wasVisible, setWasVisible] = React.useState(visible)
  const [now, setNow] = React.useState(() => Date.now())
  if (wasVisible !== visible) {
    setWasVisible(visible)
    if (visible) {
      setMode('current'); setSeconds(DEFAULT_LIVE_SECONDS); setApprox(false); setCaption(''); setQuery(''); setResults([]); setFix(null)
    }
  }
  React.useEffect(() => {
    if (!visible) return
    const first = setTimeout(() => { setNow(Date.now()); void check() }, 0)
    const clock = setInterval(() => setNow(Date.now()), 30_000)     // "until 14:30" stays honest while the sheet is open
    return () => { clearTimeout(first); clearInterval(clock) }
  }, [visible, check])

  const ask = async () => {
    const p = await Location.requestForegroundPermissionsAsync()
    if (p.granted) { setPerm('granted'); await readFix() }
    else setPerm(p.canAskAgain ? 'denied' : 'blocked')
  }

  const search = async () => {
    const q = query.trim()
    if (!q) return
    setSearching(true)
    try {
      const hits = await Location.geocodeAsync(q)
      const out: Fix[] = []
      for (const h of hits.slice(0, 4)) {
        const place = await Location.reverseGeocodeAsync({ latitude: h.latitude, longitude: h.longitude }).then(r => r[0] ?? null).catch(() => null)
        out.push({
          latitude: h.latitude, longitude: h.longitude, accuracy: null, mocked: false, approximate: false,
          name: place ? (place.name || place.street || place.city || q) : q,
          address: place ? [place.street, place.city, place.country].filter(Boolean).join(', ') : '',
        })
      }
      setResults(out)
      if (!out.length) toast.warn('No place found with that name.')
    } catch { toast.warn('Place search is not available right now.') }
    finally { setSearching(false) }
  }

  const shown = fix && approx ? { ...fix, latitude: roundApprox(fix.latitude), longitude: roundApprox(fix.longitude) } : fix
  const poor = isPoorAccuracy(fix?.accuracy) && !approx
  const endsAtMs = now + seconds * 1000

  const sendFix = async (f: Fix, live: boolean) => {
    setBusy(true)
    try {
      const approximate = approx || f.approximate
      if (live) {
        const view = await api.chatPlus.locations.startLive(conversationId, {
          latitude: f.latitude, longitude: f.longitude, accuracyMeters: f.accuracy, durationSeconds: seconds,
          approximate, mocked: f.mocked, caption: caption.trim() || undefined,
        })
        adoptShare(view)
        toast.ok('Sharing your live location')
      } else {
        const place = f.name ? { name: f.name, address: f.address } : await Location.reverseGeocodeAsync(f).then(r => r[0] ?? null).catch(() => null)
        await onSendStatic({
          latitude: f.latitude, longitude: f.longitude, accuracyMeters: f.accuracy, approximate, mocked: f.mocked,
          name: (place as any)?.name || (place as any)?.street || (place as any)?.city || '',
          address: (place as any)?.address ?? [(place as any)?.street, (place as any)?.city].filter(Boolean).join(', '),
          caption: caption.trim() || undefined,
        })
      }
      onClose()
    } catch (e) {
      toast.error(chatError(e, 'Could not share your location'))
      if (codeOf(e) === 'LIVE_LOCATION_ALREADY_ACTIVE') onClose()
    } finally { setBusy(false) }
  }

  const grantedBody = (
    <>
      {fix ? (
        <View style={[styles.readout, { backgroundColor: c.surfaceSunken, borderColor: poor ? c.danger : c.border }]}>
          <Icon name="location" size={22} color={c.accentInk} filled />
          <View style={styles.flex}>
            <Text variant="headline" align="ui" selectable>{formatCoords(shown!.latitude, shown!.longitude, approx ? 3 : 5)}</Text>
            <Text variant="footnote" tone={poor ? 'danger' : 'muted'} align="ui">{accuracyLabel(fix.accuracy, approx || fix.approximate)}</Text>
          </View>
          <Touchable onPress={() => void readFix()} feedback="dim" noAutoHitSlop hitSlop={8} accessibilityLabel="Read my position again">
            <Icon name="refresh" size={18} color={c.textMuted} />
          </Touchable>
        </View>
      ) : fixError ? (
        <Callout tone="danger">{fixError}</Callout>
      ) : (
        <Text variant="footnote" tone="muted" align="ui">Finding your position…</Text>
      )}

      {poor ? <Callout tone="info">The position may be off by more than 100 m. You can send it anyway, or try again outdoors.</Callout> : null}
      {fix?.mocked ? <Callout tone="info">This device reports a mock location. The message will be marked “Unverified”.</Callout> : null}

      <Touchable
        onPress={() => setApprox(a => !a)}
        feedback="dim"
        noAutoHitSlop
        accessibilityRole="checkbox"
        accessibilityState={{ checked: approx }}
        style={styles.toggleRow}
      >
        <Icon name={approx ? 'checkCircle' : 'addCircle'} size={20} color={approx ? c.accent : c.textFaint} filled={approx} />
        <View style={styles.flex}>
          <Text variant="body" align="ui">Share approximate location</Text>
          <Text variant="footnote" tone="muted" align="ui">Rounds to about 100 m before it leaves your phone.</Text>
        </View>
      </Touchable>

      <View style={styles.modes}>
        <Chip label="Send current location" selected={mode === 'current'} onPress={() => setMode('current')} />
        <Chip label="Share live location" selected={mode === 'live'} onPress={() => !liveBlocked && setMode('live')} icon="broadcast" />
      </View>

      {liveBlocked ? <Text variant="footnote" tone="muted" align="ui">{liveBlocked}</Text> : null}

      {mode === 'live' && !liveBlocked ? (
        <View style={styles.live}>
          <View style={styles.modes}>
            {LIVE_DURATIONS.map(d => (
              <Chip key={d.seconds} label={d.label} size="sm" selected={seconds === d.seconds} onPress={() => setSeconds(d.seconds)} />
            ))}
          </View>
          <Callout tone="info">
            {shareConfirmation({ who: audience, people: isGroup ? memberCount : null, endsAtMs })}
            {' '}Only your latest position is kept, and you can stop at any time. While the app is closed, updates pause.
          </Callout>
          {isGroup && memberCount > 1 ? (
            <Text variant="footnote" tone="muted" align="ui">Everyone in this group can see where you are — {memberCount} people.</Text>
          ) : null}
        </View>
      ) : null}

      <Field label="Caption" value={caption} onChangeText={setCaption} placeholder="Add a caption (optional)" maxLength={1024} />

      <Button
        label={mode === 'live' ? 'Start sharing' : 'Send location'}
        onPress={() => fix && void sendFix(fix, mode === 'live' && !liveBlocked)}
        disabled={!fix || busy}
        loading={busy}
        size="lg"
        block
        icon={mode === 'live' ? 'broadcast' : 'send'}
      />
    </>
  )

  const placeSearch = (
    <View style={styles.search}>
      <Text variant="subhead" weight="600" align="ui">Or pick a place by name</Text>
      <Field value={query} onChangeText={setQuery} placeholder="Search for a place" returnKeyType="search" onSubmitEditing={() => void search()}
        action={{ icon: 'search', label: 'Search', onPress: () => void search() }} />
      {searching ? <Text variant="footnote" tone="muted" align="ui">Searching…</Text> : null}
      {results.map((r, i) => (
        <Touchable key={i} onPress={() => void sendFix(r, false)} feedback="dim" noAutoHitSlop style={styles.place} accessibilityLabel={`Send ${r.name}`}>
          <Icon name="location" size={18} color={c.accentInk} />
          <View style={styles.flex}>
            <Text variant="body" align="auto" numberOfLines={1}>{r.name}</Text>
            {r.address ? <Text variant="footnote" tone="muted" align="auto" numberOfLines={1}>{r.address}</Text> : null}
          </View>
        </Touchable>
      ))}
    </View>
  )

  return (
    <Sheet visible={visible} onClose={onClose} title="Share location" maxHeightRatio={0.92}>
      <View style={styles.body}>
        {perm === 'checking' ? <Text variant="footnote" tone="muted" align="ui">Checking location access…</Text> : null}

        {perm === 'explain' ? (
          <>
            <Text variant="body" align="ui">
              Nibras reads your position only when you choose to share it. Nothing is collected in the background, and
              your location is never used for ads or recommendations.
            </Text>
            <Button label="Continue" onPress={() => void ask()} size="lg" block />
          </>
        ) : null}

        {perm === 'denied' ? (
          <>
            <Callout tone="info">Without location access you can’t send where you are right now, but you can still pick a place by name.</Callout>
            <Button label="Allow location access" onPress={() => void ask()} variant="secondary" block />
            {placeSearch}
          </>
        ) : null}

        {perm === 'blocked' ? (
          <>
            <Callout tone="info">Location is turned off for Nibras. Turn it on in Settings to share where you are. You can still pick a place by name.</Callout>
            <Button label="Open Settings" onPress={() => { void Linking.openSettings() }} variant="secondary" block />
            {placeSearch}
          </>
        ) : null}

        {perm === 'servicesOff' ? (
          <>
            <Callout tone="info">Location services are turned off on this phone. Turn them on, then come back.</Callout>
            <Button
              label={Platform.OS === 'android' ? 'Open location settings' : 'Open Settings'}
              onPress={() => { if (Platform.OS === 'android') void Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => Linking.openSettings()); else void Linking.openSettings() }}
              variant="secondary"
              block
            />
            <Button label="I turned it on — try again" onPress={() => void check()} variant="ghost" block />
            {placeSearch}
          </>
        ) : null}

        {perm === 'granted' ? <>{grantedBody}{placeSearch}</> : null}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.md },
  flex: { flex: 1 },
  readout: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderWidth: StyleSheet.hairlineWidth },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  live: { gap: space.sm },
  search: { gap: space.sm, paddingTop: space.sm },
  place: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs2 },
})
