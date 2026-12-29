/* =========================================================
   Reels for a person without an account (docs/guest/BRIEF.md
   4.1, 4.2, 4.5). The first screen a guest sees.

   The same ReelPager as everyone: the video, the rail, the
   caption, the creator. Different around it:
     - ONE feed (the public "latest"); no Following tab;
     - the corner buttons are Settings (language, appearance) and
       the camera, which opens the gate instead of the recorder;
     - nothing is sent about what is watched (no view, no watch
       time); the watched reels' topics are kept on this phone for
       "Use what I watched" after sign-up;
     - the soft nudge counts reels (useReelNudge);
     - a sheet that opens over the reel pauses it, and it resumes.

   `seedId` opens the pager on one reel (/reels/:id) and continues
   with the public feed after it. A reel that is not available
   (hidden, removed, private, never existed) is ONE plate.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useIsFocused, useRouter, type Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '@/shared/api'
import { requireAccount } from '@/shared/session/gatePort'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { ReelPlate, ReelSkeleton } from '@/features/reels/components/FeedStates'
import { ReelPager } from '@/features/reels/components/ReelPager'
import { STAGE } from '@/features/reels/components/skin'
import type { ViewPost } from '@/features/reels/components/types'
import { UnavailablePlate } from '../components/UnavailablePlate'
import { useOverlayOpen } from '../hooks/useGateState'
import { useGuestPages } from '../hooks/useGuestPages'
import { useGuestWatch } from '../hooks/useGuestWatch'
import { useReelNudge } from '../hooks/useReelNudge'
import { openGuestSettings } from '../lib/gateBus'
import { viewPostFrom } from '../lib/adapters'
import { useGuestText } from '../lib/useGuestText'
import type { GuestPost, GuestRes } from '../types'

const noopSetItems = () => {}

export function GuestReelsView({ seedId = null, inTabs = false }: { seedId?: string | null; inTabs?: boolean }) {
  const t = useTheme()
  const { t: tx } = useGuestText()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const focused = useIsFocused()
  const overlay = useOverlayOpen()

  const [seed, setSeed] = React.useState<{ row: ViewPost | null; state: 'loading' | 'ready' | 'unavailable' | 'error' }>({ row: null, state: seedId ? 'loading' : 'ready' })
  const loadSeed = React.useCallback(async () => {
    if (!seedId) return
    setSeed({ row: null, state: 'loading' })
    const res: GuestRes<GuestPost> = await api.guest.post(seedId)
    if (res.ok) setSeed({ row: viewPostFrom(res.value), state: 'ready' })
    else setSeed({ row: null, state: res.failure.kind === 'not_available' ? 'unavailable' : 'error' })
  }, [seedId])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read the opened reel once per id
  React.useEffect(() => { void loadSeed() }, [loadSeed])

  const pages = useGuestPages<GuestPost>(
    cursor => api.guest.reels({ cursor }), p => p.id,
    { deps: [seedId], enabled: seed.state === 'ready' },
  )
  const items = React.useMemo<ViewPost[]>(() => {
    const rest = pages.items.filter(p => p.id !== seedId).map(viewPostFrom)
    return seed.row ? [seed.row, ...rest] : rest
  }, [pages.items, seed.row, seedId])

  const [active, setActive] = React.useState<ViewPost | null>(null)
  const onIndexChange = React.useCallback((_i: number, item: ViewPost | undefined) => { setActive(item ?? null) }, [])
  const activeId = active?.id ?? items[0]?.id ?? null
  const running = focused && !overlay
  const core = React.useCallback(() => (seedId ? `/reels/${seedId}` : '/reels'), [seedId])
  useReelNudge(activeId, running, core)
  const activeRow = (active ?? items[0]) as any
  useGuestWatch(activeRow ? { id: activeRow.id, tags: activeRow.tagKeys ?? [], durationMs: activeRow.durationMs ?? null } : null, running)

  const chromeTop = insets.top + 6
  const bottomInset = inTabs ? t.layout.tabBarHeight + Math.max(insets.bottom, 8) + 12 : Math.max(insets.bottom, 8) + 16

  const chrome = (
    <View style={[styles.topChrome, { top: chromeTop, zIndex: t.zIndex.header }]} pointerEvents="box-none">
      {inTabs ? (
        <Touchable onPress={openGuestSettings} feedback="scale" haptic="light" noAutoHitSlop accessibilityLabel={tx('settings.open')} style={styles.glassButton}>
          <Icon name="settings" size={19} color={STAGE.fg} />
        </Touchable>
      ) : (
        <Touchable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/reels' as Href))}
          feedback="scale" noAutoHitSlop accessibilityLabel={tx('net.back')} style={styles.glassButton}
        >
          <Icon name={t.isRTL ? 'forward' : 'back'} size={22} color={STAGE.fg} />
        </Touchable>
      )}
      <Text variant="headline" color={STAGE.fg} align="center" numberOfLines={1} style={styles.title} accessibilityRole="header">{tx('tab.reels')}</Text>
      <Touchable
        onPress={() => { requireAccount('create', null) }}
        feedback="scale" haptic="light" noAutoHitSlop accessibilityLabel={tx('reels.camera')} style={styles.glassButton}
      >
        <Icon name="camera" size={19} color={STAGE.fg} />
      </Touchable>
    </View>
  )

  const retry = () => { if (seed.state === 'error') void loadSeed(); else pages.reload() }
  const body = () => {
    if (seed.state === 'unavailable') return <UnavailablePlate dark />
    if (seed.state === 'loading' || (pages.state === 'loading' && !items.length)) return <Skeleton bottomInset={bottomInset} />
    if (!items.length) {
      if (pages.state === 'offline' || seed.state === 'error') return <ReelPlate icon="videoOff" title={tx('net.offline.title')} body={tx('net.offline.body')} actionLabel={tx('net.retry')} onAction={retry} />
      if (pages.state === 'rate_limited') return <ReelPlate icon="clock" title={tx('net.wait', { seconds: pages.retryAfterSec })} actionLabel={tx('net.retry')} onAction={retry} />
      if (pages.state === 'failed') return <ReelPlate icon="videoOff" title={tx('net.failed.title')} body={tx('net.failed.body')} actionLabel={tx('net.retry')} onAction={retry} />
      return <ReelPlate icon="reels" title={tx('reels.empty.title')} body={tx('reels.empty.body')} actionLabel={tx('net.retry')} onAction={retry} />
    }
    return (
      <ReelPager
        items={items}
        setItems={noopSetItems as any}
        source="latest"
        onIndexChange={onIndexChange}
        onEndReached={pages.loadMore}
        refreshing={pages.refreshing}
        onRefresh={pages.refresh}
        chromeTop={chromeTop + 46}
        bottomInset={bottomInset}
        held={overlay}
      />
    )
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {body()}
      {chrome}
    </View>
  )
}

function Skeleton({ bottomInset }: { bottomInset: number }) {
  const [size, setSize] = React.useState({ w: 0, h: 0 })
  return (
    <View style={styles.root} onLayout={e => { const { width, height } = e.nativeEvent.layout; setSize(s => (s.w === width && s.h === height ? s : { w: width, h: height })) }}>
      {size.h ? <ReelSkeleton width={size.w} height={size.h} bottomInset={bottomInset} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: STAGE.black },
  topChrome: { position: 'absolute', start: 0, end: 0, height: 40, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, gap: space.sm },
  title: { flex: 1 },
  /* Square, by the owner's rule: no plate in guest mode is a circle. */
  glassButton: { width: 40, height: 40, borderRadius: 0, backgroundColor: STAGE.glassStrong, alignItems: 'center', justifyContent: 'center' },
})
