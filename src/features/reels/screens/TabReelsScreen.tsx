/* =========================================================
   Reels — the tab.

   Two feeds behind one pager: LATEST (everything, newest first — it
   walks UTC day buckets backwards) and FOLLOWING (only people you
   follow, newest first — a cursor). They page differently (see
   useReelFeed). For You and Friends still exist in the hook for the
   other screens that use them, but the header no longer offers them.
   The last tab is remembered, and Latest is the default. Switching tabs empties the
   list and resets the dedupe set — showing the previous feed's
   reels under the new label for the length of a request is
   worse than a skeleton.

   No SafeAreaView anywhere: the video is full-bleed and the
   insets are applied to the CHROME only. A safe-area frame
   here would letterbox every reel on a notched phone.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { isNetworkError } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'
import { useTabRetap } from '@/shared/navigation/tabEvents'
import { OfflinePill, ReelErrorPlate, ReelPlate, ReelSkeleton } from '@/features/reels/components/FeedStates'
import { ReelPager } from '@/features/reels/components/ReelPager'
import { takeCreatedReel } from '@/features/reels/components/reelInbox'
import { ReelTopTabs } from '@/features/reels/components/ReelTopTabs'
import { STAGE } from '@/features/reels/components/skin'
import { useReelFeed } from '@/features/reels/components/useReelFeed'
import { FEED_TAB_OPTIONS, type FeedTab } from '@/features/reels/lib/reelTabs'
import { loadFeedTab, saveFeedTab } from '@/features/reels/services/reelTabPrefs'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Touchable } from '@/shared/ui'
import { guestBranch } from '@/shared/session/guestBranch'
import { GuestReelsTab } from '@/features/guest/views/routes'

const TABS = FEED_TAB_OPTIONS as { value: FeedTab; label: string }[]

function ReelsTabScreen() {
  const t = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { signedIn } = useAuth()
  const [tab, setTabState] = React.useState<FeedTab>(loadFeedTab)
  const setTab = React.useCallback((next: FeedTab) => { setTabState(next); saveFeedTab(next) }, [])
  /* Bumped to force the pager back to the top — see the publish hand-off. */
  const [pagerNonce, setPagerNonce] = React.useState(0)

  const feed = useReelFeed({ kind: tab })
  const { items, setItems, loading, refreshing, error, refresh, reload, loadMore, caughtUp, wellbeing } = feed

  /* A reel you just published is prepended rather than waited for. Following
     excludes your own by construction, and Latest only learns of it on the
     next fetch — refetching alone would leave you staring at a feed that
     does not contain the thing you just made. Jumping to it also makes the
     publish feel finished. */
  useFocusEffect(React.useCallback(() => {
    const fresh = takeCreatedReel()
    if (!fresh?.id) return
    setItems(prev => (prev.some(p => p.id === fresh.id) ? prev : [fresh, ...prev]))
    /* Remount the pager so it lands on the prepended reel. Its `initialIndex`
       is read once at mount, and a bare prepend would shift every row under a
       reader who was mid-scroll. Cheap here: this fires only on a publish. */
    setPagerNonce(n => n + 1)
  }, [setItems]))

  /* Re-tap: first jump to the first reel (remount the pager at the top); a
     re-tap while already on the first reel refreshes the feed. */
  const indexRef = React.useRef(0)
  const onIndexChange = React.useCallback((i: number) => { indexRef.current = i }, [])
  useTabRetap('reels', () => {
    if (indexRef.current > 0) {
      indexRef.current = 0
      setPagerNonce(n => n + 1)
    } else {
      refresh()
    }
  })

  const tabBar = t.layout.tabBarHeight + Math.max(insets.bottom, 8)
  const bottomInset = tabBar + 12
  const chromeTop = insets.top + 6

  const chrome = (
    <View style={[styles.topChrome, { top: chromeTop, zIndex: t.zIndex.header }]} pointerEvents="box-none">
      {/* A pure spacer that balances the camera button, and an `auto` View would
          swallow taps meant for the reel in the top-left corner — the same
          fix reels/[id].tsx made for its own spacer. */}
      <View style={styles.leftSlot} pointerEvents="none" />
      <ReelTopTabs options={TABS} value={tab} onChange={setTab} />
      <Touchable
        onPress={() => router.push('/create/reel/record')}
        feedback="scale"
        haptic="light"
        noAutoHitSlop
        accessibilityLabel="Create a reel"
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        style={styles.glassButton}
      >
        <Icon name="camera" size={19} color={STAGE.fg} />
      </Touchable>
    </View>
  )

  const body = () => {
    if (loading && !items.length) return <ReelSkeletonScreen />
    if (error && !items.length) return <ReelErrorPlate error={error} onRetry={reload} />
    if (!items.length) return <EmptyForTab tab={tab} signedIn={signedIn} onBrowseLatest={() => setTab('latest')} />
    return (
      <ReelPager
        key={`${tab}:${pagerNonce}`}
        items={items}
        setItems={setItems}
        source={tab}
        onIndexChange={onIndexChange}
        onEndReached={loadMore}
        refreshing={refreshing}
        onRefresh={refresh}
        chromeTop={chromeTop + 46}
        bottomInset={bottomInset}
        caughtUp={caughtUp}
        wellbeing={wellbeing}
      />
    )
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {body()}
      {chrome}
      {error && isNetworkError(error) && items.length ? <OfflinePill top={chromeTop + 46} /> : null}
    </View>
  )
}

function ReelSkeletonScreen() {
  const [size, setSize] = React.useState({ w: 0, h: 0 })
  return (
    <View
      style={styles.root}
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout
        setSize(s => (s.w === width && s.h === height ? s : { w: width, h: height }))
      }}
    >
      {size.h ? <ReelSkeleton width={size.w} height={size.h} /> : null}
    </View>
  )
}

function EmptyForTab({
  tab, signedIn, onBrowseLatest,
}: { tab: FeedTab; signedIn: boolean; onBrowseLatest: () => void }) {
  const router = useRouter()

  if (tab === 'following') {
    /* The endpoint answers 200 [] for anonymous callers rather than 401, so an
       empty Following tab is ambiguous — branch on the session, not the list. */
    if (!signedIn) {
      return (
        <ReelPlate
          icon="person"
          title="Sign in to see reels from people you follow"
          body="Your Following feed is built from the accounts you follow."
          actionLabel="Sign in"
          onAction={() => router.push('/(auth)/sign-in')}
          secondaryLabel="See Latest"
          onSecondary={onBrowseLatest}
        />
      )
    }
    return (
      <ReelPlate
        icon="people"
        title="Nothing from your circle yet"
        body="Reels from people you follow show up here."
        actionLabel="Find people to follow"
        onAction={() => router.push('/explore')}
        secondaryLabel="See Latest"
        onSecondary={onBrowseLatest}
      />
    )
  }

  if (tab === 'latest') {
    return (
      <ReelPlate
        icon="clock"
        title="No reels in the last week."
        body="The Latest feed walks back one day at a time — nothing has been posted since."
        actionLabel="Create a reel"
        onAction={() => router.push('/create/reel/record')}
      />
    )
  }

  return null
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: STAGE.black },
  topChrome: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
  },
  leftSlot: { width: 40, height: 40 },
  glassButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: STAGE.glassStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

/* One route, two screens: a person without an account gets the public one (guest mode). */
export default guestBranch(ReelsTabScreen, GuestReelsTab)
