/* =========================================================
   Media viewer.

   Gesture composition, in the order that matters:

     pinch      scale 1..4, springs back to 1 on release
     pan        ENABLED ONLY WHILE ZOOMED. At scale 1 the pager
                owns horizontal movement, and a pan that fights
                it makes swiping between pages feel broken.
     double tap fit ↔ 2.5×
     swipe down at scale 1 only, drags the page with the finger
                and dims the backdrop in proportion — the
                dismissal is legible before it commits.

   Everything sits on opaque black. A broken image gets an
   honest placeholder, never an error toast over a black screen.
   ========================================================= */
import React from 'react'
import { ScrollView, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated'
import { Image } from 'expo-image'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { useVideoPlayer, VideoView } from 'expo-video'
import * as MediaLibrary from '@/shared/device/media-library-legacy'
import * as Clipboard from '@/shared/device/clipboard'
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, errorText } from '@/shared/api'
import { toLocalFile } from '@/features/media/services/localFile'
import { useAsync } from '@/shared/hooks/useAsync'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { useCarouselMirrored } from '@/shared/hooks/useCarouselMirrored'
import { offsetForPage, pageFromOffset } from '@/shared/lib/carouselRtl'
import { space } from '@/shared/theme/tokens'
import { withAlpha } from '@/shared/theme/colors'
import { ActionSheet, ExpandableCaption, Icon, Spinner, Text, Touchable, toast } from '@/shared/ui'
import { reportHref } from '@/features/moderation/components/Moderation'
import { PostActions } from '@/features/posts/components/PostActions'
import { useEngagement } from '@/features/posts/components/useEngagement'
import { albumToMedia } from '@/features/posts/components/albumMedia'
import { MediaDots } from '@/shared/ui/MediaDots'
import { CaptionOverlay } from '@/features/media/components/CaptionOverlay'
import type { FeedMedia, PostView } from '@/features/feeds/components/types'
import { useReelPrefs } from '@/features/reels'

const DISMISS_AT = 120

export default function MediaViewerScreen() {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const { id, index } = useLocalSearchParams<{ id: string; index?: string }>()

  const post = useAsync<PostView>(() => api.posts.get(id), { enabled: !!id, deps: [id] })
  /* This screen re-reads the post independently, so it must apply the SAME
     album-wins precedence as the detail screen — otherwise the `index` param
     handed over by a carousel tap points into a different list. */
  const album = useAsync<any[]>(() => api.posts.media.list(id), { enabled: !!id, deps: [id] })
  const [page, setPage] = React.useState(() => Math.max(0, Number(index) || 0))
  const [chrome, setChrome] = React.useState(true)
  const [menu, setMenu] = React.useState(false)
  /* While a photo is zoomed the pan belongs to the image, so the pager must
     let go of the horizontal axis. */
  const [pagerLocked, setPagerLocked] = React.useState(false)
  const mirrored = useCarouselMirrored()
  const pagerRef = React.useRef<ScrollView>(null)

  const media = album.data?.length ? albumToMedia(album.data) : (post.data?.media || [])
  const current = media[page]

  /* Deep-linked openings are the only ones the detail screen did not already
     report — going through it twice is harmless (the server dedups over a
     7-day window) but pointless. */
  React.useEffect(() => {
    if (!id) return
    const timer = setTimeout(() => { api.posts.recordView(id).catch(() => {}) }, 600)
    return () => clearTimeout(timer)
  }, [id])

  React.useEffect(() => {
    if (!post.data || !media.length) return
    const start = Math.min(media.length - 1, Math.max(0, Number(index) || 0))
    if (start > 0) requestAnimationFrame(() => pagerRef.current?.scrollTo({ x: offsetForPage(start, width, media.length, mirrored), animated: false }))
  }, [post.data, media.length, index, width, mirrored])

  const patch = React.useCallback((_pid: string, fn: (p: any) => any) => {
    post.setData(p => (p ? fn(p) : p))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const { toggleLike, toggleSave } = useEngagement<any>(patch)

  const drag = useSharedValue(0)
  const backdrop = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(0.75, Math.abs(drag.value) / (height * 0.7)),
  }))
  const pageStyle = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }))

  const close = React.useCallback(() => { router.back() }, [router])
  /* Stable, so each Page's composed gesture survives a chrome toggle. */
  const toggleChrome = React.useCallback(() => setChrome(v => !v), [])

  const saveToDevice = async () => {
    const url = current?.url
    if (!url) return
    try {
      const perm = await MediaLibrary.requestPermissionsAsync()
      if (!perm.granted) {
        toast.warn('Allow photo access in Settings to save')
        return
      }
      await MediaLibrary.saveToLibraryAsync(await toLocalFile(url, 'ika-media'))
      toast.ok('Saved to your device')
    } catch (e: any) {
      /* errorText() calls ANY error without an HTTP status "offline" — which
         is a lie for a local failure (file system, gallery, permission). Only a
         real ApiError gets the server wording; the rest says what broke. */
      console.error('[save] failed', url, e?.code, e?.message)
      toast.error(e?.status != null ? errorText(e) : `Couldn't save: ${String(e?.message ?? e).slice(0, 120)}`)
    }
  }

  /* The one surface in the app that has to be genuinely opaque black. Derived
     from the fixed `overlay` role rather than written as a hex, so a palette
     change still reaches it. */
  const black = withAlpha(c.overlayBg, 1)

  return (
    <View style={[styles.root, { backgroundColor: black }]}>
      <StatusBar hidden />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: black }, backdrop]} />

      {post.loading ? (
        <View style={styles.center}><Spinner size="large" /></View>
      ) : !media.length ? (
        <View style={styles.center}>
          <Icon name="image" size={34} color={c.overlayTextMuted} />
          <Text variant="callout" color={c.overlayTextMuted} align="center" style={{ marginTop: space.sm2 }}>
            This file isn’t available
          </Text>
        </View>
      ) : (
        <Animated.View style={[styles.flex, pageStyle]}>
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            scrollEnabled={!pagerLocked}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={e => setPage(pageFromOffset(e.nativeEvent.contentOffset.x, width, media.length, mirrored))}
          >
            {media.map((m, i) => (
              /* ±1 window: an album otherwise decoded every original at once
                 for one visible page. The wrapper keeps each page's slot in
                 the paging ScrollView. */
              <View key={`${m.url}:${i}`} style={{ width, height }}>
                {Math.abs(i - page) <= 1 ? (
                  <Page
                    media={m}
                    width={width}
                    height={height}
                    active={i === page}
                    drag={drag}
                    onTap={toggleChrome}
                    onDismiss={close}
                    onZoomChanged={setPagerLocked}
                  />
                ) : null}
              </View>
            ))}
          </ScrollView>
        </Animated.View>
      )}

      {chrome ? (
        <>
          <View style={[styles.topBar, { paddingTop: insets.top }]}>
            <Touchable onPress={close} feedback="scale" accessibilityLabel="Close" style={styles.iconBtn}>
              <Icon name="close" size={24} color={c.overlayText} />
            </Touchable>
            {media.length > 1 ? (
              <Text variant="subhead" weight="600" color={c.overlayText} align="center" style={styles.flex}>
                {page + 1} / {media.length}
              </Text>
            ) : <View style={styles.flex} />}
            <Touchable onPress={() => setMenu(true)} feedback="scale" accessibilityLabel="More" style={styles.iconBtn}>
              <Icon name="more" size={22} color={c.overlayText} />
            </Touchable>
          </View>

          <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 6 }]}>
            {post.data?.body ? (
              /* Instagram style over the media: two lines, the text itself expands/collapses. */
              <ExpandableCaption text={post.data.body} lines={2} variant="callout" color={c.overlayText} style={styles.caption} />
            ) : null}
            {/* THE dots (shared/ui MediaDots): any count, the window slides past five. */}
            <MediaDots count={media.length} active={page} inline style={styles.dots} />
            {post.data ? (
              <PostActions
                tone="overlay"
                liked={post.data.liked}
                saved={post.data.saved}
                likes={post.data.likes}
                comments={post.data.comments}
                shares={post.data.shares}
                onLike={() => { void toggleLike(post.data) }}
                onSave={() => { void toggleSave(post.data) }}
                onComment={() => router.push({ pathname: '/post/[id]', params: { id, focus: 'comment' } })}
                onShare={() => router.push(`/post/${id}/share`)}
                style={styles.actions}
              />
            ) : null}
          </View>
        </>
      ) : null}

      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: 'Save to device', icon: 'download', onPress: () => { void saveToDevice() } },
          {
            label: 'Copy link',
            icon: 'link',
            onPress: async () => {
              try {
                const info: any = await api.posts.shareLink(id)
                await Clipboard.setStringAsync(info?.shortUrl || info?.canonicalUrl || '')
                await api.posts.recordShare(id).catch(() => {})
                toast.ok('Link copied')
              } catch (e) { toast.error(errorText(e)) }
            },
          },
          {
            label: 'Report',
            icon: 'flag',
            destructive: true,
            onPress: () => router.push(reportHref({
              targetType: 'POST',
              targetId: id,
              authorId: post.data?.author ? String(post.data.author) : undefined,
              name: post.data?._author?.full || undefined,
              avatar: post.data?._author?.profileImage || undefined,
            })),
          },
        ]}
      />
    </View>
  )
}

/* ---------------------------------------------------------
   One page.
   --------------------------------------------------------- */

function Page({
  media, width, height, active, drag, onTap, onDismiss, onZoomChanged,
}: {
  media: FeedMedia
  width: number
  height: number
  active: boolean
  drag: SharedValue<number>
  onTap: () => void
  onDismiss: () => void
  onZoomChanged: (zoomed: boolean) => void
}) {
  const t = useTheme()
  const [broken, setBroken] = React.useState(false)
  /* Mirrored from the SETTLED scale: gesture enablement and the pager's
     scrollEnabled are JS-side config, so the worklets report zoom crossings
     up rather than branching per frame. */
  const [zoomed, setZoomed] = React.useState(false)
  const setZoom = React.useCallback((z: boolean) => {
    setZoomed(z)
    onZoomChanged(z)
  }, [onZoomChanged])

  const scale = useSharedValue(1)
  const saved = useSharedValue(1)
  const tx = useSharedValue(0)
  const ty = useSharedValue(0)
  const startX = useSharedValue(0)
  const startY = useSharedValue(0)

  const spring = t.motion.spring
  const reset = React.useCallback(() => {
    scale.set(withSpring(1, spring))
    saved.set(1)
    tx.set(withSpring(0, spring))
    ty.set(withSpring(0, spring))
    setZoom(false)
  }, [scale, saved, tx, ty, spring, setZoom])

  /* Every page of the album re-renders when the pager or the chrome moves, and
     GestureDetector diffs its gesture by identity — rebuilding these four
     objects re-registers the handler config with the native module for every
     mounted page. Built once per page instead. */
  const gesture = React.useMemo(() => {
    /* Captured in JS — t.ms cannot run inside a worklet. */
    const outMs = t.ms(180)
    const pinch = Gesture.Pinch()
      .onUpdate(e => { scale.set(Math.min(4, Math.max(1, saved.get() * e.scale))) })
      .onEnd(() => {
        saved.set(scale.get())
        if (scale.value <= 1.02) {
          scale.set(withSpring(1, spring)); saved.set(1); tx.set(withSpring(0)); ty.set(withSpring(0))
          runOnJS(setZoom)(false)
        } else {
          runOnJS(setZoom)(true)
        }
      })

    /* At fit the horizontal axis belongs to the pager, and the offsets are
       what tell gesture-handler so — an unconstrained pan claims the touch on
       the first pixel and a swipe to the next photo moves nothing. */
    const dismissPan = Gesture.Pan()
      .enabled(!zoomed)
      .activeOffsetY([-14, 14])
      .failOffsetX([-24, 24])
      .onUpdate(e => { if (e.translationY > 0) drag.set(e.translationY) })
      .onEnd(e => {
        if (e.translationY > DISMISS_AT || e.velocityY > 1200) {
          drag.set(withTiming(height, { duration: outMs }))
          runOnJS(onDismiss)()
        } else {
          drag.set(withSpring(0, spring))
        }
      })

    /* While zoomed a pan is a pan around the image, both axes; the parent has
       released the pager. */
    const zoomPan = Gesture.Pan()
      .enabled(zoomed)
      .averageTouches(true)
      .onBegin(() => { startX.set(tx.get()); startY.set(ty.get()) })
      .onUpdate(e => {
        tx.set(startX.get() + e.translationX)
        ty.set(startY.get() + e.translationY)
      })

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd((e, ok) => {
        if (!ok) return
        if (scale.value > 1.02) { runOnJS(reset)(); return }
        /* Zoom toward the tap point so the thing under the finger stays there. */
        scale.set(withSpring(2.5, spring))
        saved.set(2.5)
        tx.set(withSpring((width / 2 - e.x) * 1.5, spring))
        ty.set(withSpring((height / 2 - e.y) * 1.5, spring))
        runOnJS(setZoom)(true)
      })

    const singleTap = Gesture.Tap().numberOfTaps(1).onEnd((_e, ok) => { if (ok) runOnJS(onTap)() })

    return Gesture.Simultaneous(
      Gesture.Exclusive(doubleTap, singleTap),
      Gesture.Simultaneous(pinch, dismissPan, zoomPan),
    )
  }, [scale, saved, tx, ty, startX, startY, drag, spring, width, height, reset, onTap, onDismiss, zoomed, setZoom, t])

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }))

  if (media.type === 'VIDEO' && media.url) {
    /* The pager renders EVERY page, and a paused expo-video player still holds
       its decoder and its buffered source — a mixed album would open one per
       video when only one can be seen. So the player exists only for the page
       you are on; the others are their poster, the same rule ActiveVideo and
       useReelPlayerPool enforce. */
    return (
      <View style={{ width, height }}>
        {active ? (
          <VideoPage url={media.url} videoId={(media as any).assetId ?? null} />
        ) : (
          <>
            {media.poster ? (
              /* A dead poster degrades to the posterless page — dark ground
                 plus the play glyph. */
              <RemoteImage
                source={media.poster}
                fallback="hidden"
                style={StyleSheet.absoluteFill}
                contentFit="contain"
                transition={0}
                cachePolicy="memory-disk"
              />
            ) : null}
            <View style={styles.center} pointerEvents="none">
              <Icon name="play" size={34} color={t.colors.overlayText} filled />
            </View>
          </>
        )}
      </View>
    )
  }

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width, height }}>
        {broken || !media.url ? (
          <View style={styles.center}>
            <Icon name="image" size={34} color={t.colors.overlayTextMuted} />
            <Text variant="callout" color={t.colors.overlayTextMuted} align="center" style={{ marginTop: space.sm2 }}>
              This file isn’t available
            </Text>
          </View>
        ) : (
          <Animated.View style={[styles.flex, imageStyle]}>
            <Image
              source={{ uri: media.url }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              transition={140}
              cachePolicy="memory-disk"
              onError={() => setBroken(true)}
              /* Album items carry the author's alt text; inline ones do not. */
              accessibilityLabel={media.alt || undefined}
              accessible={!!media.alt}
            />
          </Animated.View>
        )}
      </View>
    </GestureDetector>
  )
}

/* Mounted only for the page in view, so mounting IS the play. */
function VideoPage({ url, videoId }: { url: string; videoId?: string | null }) {
  const focused = useIsFocused()
  const { autoPip } = useReelPrefs()
  /* timeUpdate every 250 ms drives the caption overlay (it renders nothing when the video has no tracks). */
  const player = useVideoPlayer(url, p => { p.loop = true; p.timeUpdateEventInterval = 0.25 })
  React.useEffect(() => {
    /* A pushed route (share, report) leaves this screen mounted under it —
       blur, not unmount, is the navigation boundary. */
    try { focused ? player.play() : player.pause() } catch { /* released */ }
  }, [player, focused])
  return (
    <>
      {/* Native controls carry the system picture-in-picture button where the OS
          supports it (needs the expo-video plugin's supportsPictureInPicture — a
          native rebuild). Auto-enter on background follows the reels preference. */}
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls
        allowsPictureInPicture
        startsPictureInPictureAutomatically={autoPip}
      />
      {/* Uploaded WebVTT tracks (owner-provided; the video id is the media asset id). Hidden when there are none. */}
      <CaptionOverlay player={player} videoId={videoId} hls={/\.m3u8([?#]|$)/i.test(url) || /\/hls\//i.test(url)} />
    </>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxxl },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.xs,
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg },
  caption: { marginBottom: space.sm2 },
  dots: { marginBottom: space.xs2 },
  actions: { borderTopWidth: 0 },
})
