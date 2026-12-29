/* =========================================================
   MediaViewer — the full-screen viewer (create-flow brief §6.7).

   · The WHOLE picture, in its true shape, centred, inside the safe area —
     never cropped, never stretched (fitContent).
   · Pinch to zoom up to 4×, double-tap toggles 2.5× / 1×, drag to pan while
     zoomed; all maths in src/shared/lib/zoomMath.ts (unit-tested).
   · Swipe down to close — only when NOT zoomed; the backdrop fades with the drag.
   · Swipe sideways between the items of a post; a counter shows the position.
   · Tap toggles the chrome (close, counter, description, actions).
   · At most N = 3 full-size bitmaps stay decoded (current ± 1, decodeWindow).
   · Android back closes. The description (alt text) is a labelled control and
     is also the picture's accessibility label.
   · Reduced motion: no scale-in, no spring — plain fades.
   · Video: the platform's full controls. ONE player alive: only the page on
     screen builds one; its neighbours show their poster. Leaving the page or
     closing the viewer releases it.
   · Media viewer brief (docs/media/BRIEF.md §5, 2026-12-26): it is THE viewer
     of the app, opened through openMediaViewer() (features/media/viewer) for
     avatars, covers, post media and comment images. The thumbnail the card
     already has shows at once, the full picture replaces it; a spinner only
     after 300 ms; a failed load says so and offers Retry. Controls hide while
     zoomed. The new page is announced ("Photo 2 of 5"). A rotation keeps the
     item and resets the zoom.

   Gestures run through react-native-gesture-handler with `runOnJS` and drive
   Reanimated shared values — the maths stays in plain, tested TypeScript.
   Not in this version: a shared-element "grow from the card" transition (the
   card's frame is not measured); the fade/scale-in stands in for it.
   ========================================================= */
import React from 'react'
import { AccessibilityInfo, ActivityIndicator, Modal, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { VideoView, useVideoPlayer } from 'expo-video'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { useCarouselMirrored } from '@/shared/hooks/useCarouselMirrored'
import { offsetForPage, pageFromOffset } from '@/shared/lib/carouselRtl'
import { Icon, Text, Touchable } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { pickImageUrl, placeholderOf } from '@/shared/lib/imageVariants'
import {
  clampTranslate, decodeWindow, dismissProgress, doubleTapTransform, fitContent, growStart, isZoomed, pinchTransform,
  shouldDismiss, type Size, type Transform, type WindowRect,
} from '@/shared/lib/zoomMath'
import { toLayoutItem, type LayoutMediaItem } from '@/features/media/lib/layoutItems'
import { measureItem } from '@/shared/lib/mediaLayout'
import { contentDirection } from '@/shared/lib/textScript'
import { bestPlayableUrl } from '@/features/media/services/videoSource'
import { useMediaViewerText } from '@/shared/lib/useMediaViewerText'

export interface MediaViewerProps {
  visible: boolean
  media: readonly LayoutMediaItem[]
  index?: number
  onClose: () => void
  /** Saving is offered only when the owner allows downloads. */
  canDownload?: boolean
  onDownload?: (index: number) => void
  /** Called when the viewer moves to another item (keeps a caller's counter in sync). */
  onIndexChange?: (index: number) => void
  /** The tapped card's rectangle in WINDOW coordinates: the viewer grows out of it and shrinks back into it. */
  origin?: WindowRect | null
}

const IDENTITY: Transform = { scale: 1, x: 0, y: 0 }

export function MediaViewer({ visible, media, index = 0, onClose, canDownload, onDownload, onIndexChange, origin }: MediaViewerProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const reduced = t.prefs.reducedMotion

  const [page, setPage] = React.useState(Math.min(Math.max(0, index), Math.max(0, media.length - 1)))
  const [chrome, setChrome] = React.useState(true)
  const [zoomed, setZoomed] = React.useState(false)
  const [showAlt, setShowAlt] = React.useState(false)
  const pager = React.useRef<ScrollView>(null)
  const mirrored = useCarouselMirrored()

  /* drag-to-dismiss and the open animation live on shared values */
  const fade = useSharedValue(reduced ? 1 : 0)
  const drop = useSharedValue(0)
  /* The card the viewer grows from. Under reduced motion (or with no known card) it is a plain fade, as before. */
  const grow = React.useMemo(() => (reduced ? null : growStart(origin, { width: win.width, height: win.height })), [origin, reduced, win.width, win.height])
  React.useEffect(() => { fade.set(withTiming(1, { duration: t.ms(grow ? 240 : 180) })) }, [fade, t, grow])
  React.useEffect(() => { pager.current?.scrollTo({ x: offsetForPage(page, win.width, media.length, mirrored), animated: false }) }, []) // eslint-disable-line react-hooks/exhaustive-deps -- open on the requested item once

  /* A rotation keeps the item on screen (and each page resets its zoom, keyed on the width below). */
  React.useEffect(() => {
    pager.current?.scrollTo({ x: offsetForPage(page, win.width, media.length, mirrored), animated: false })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a rotation is an external event; the zoom it invalidates cannot be derived during render
    setZoomed(false)
  }, [win.width]) // eslint-disable-line react-hooks/exhaustive-deps -- only a width change re-pins the page

  const labelOf = (i: number) => {
    const m = media[i]
    return m?.alt || `${m?.type === 'VIDEO' ? tr('mediaLayout.video') : tr('mediaLayout.photo')} ${i + 1} ${tr('mediaLayout.of')} ${media.length}`
  }
  const settle = (x: number) => {
    const next = pageFromOffset(x, Math.max(1, win.width), media.length, mirrored)
    if (next !== page) { setPage(next); setZoomed(false); setShowAlt(false); onIndexChange?.(next) }
  }

  /* The screen reader hears where it is: on open, and on every new page. */
  React.useEffect(() => {
    const id = setTimeout(() => { AccessibilityInfo.announceForAccessibility(labelOf(page)) }, 400)
    return () => clearTimeout(id)
  }, [page]) // eslint-disable-line react-hooks/exhaustive-deps -- announce only when the page changes

  const viewport: Size = { width: win.width, height: win.height - insets.top - insets.bottom }
  const window3 = React.useMemo(() => decodeWindow(page, media.length), [page, media.length])
  const item = media[page]

  const close = React.useCallback(() => {
    if (reduced) { onClose(); return }
    const ms = t.ms(grow ? 200 : 140)
    fade.set(withTiming(0, { duration: ms }))
    setTimeout(onClose, ms)
  }, [fade, grow, onClose, reduced, t])

  const backdrop = useAnimatedStyle(() => ({ opacity: fade.get() * (1 - drop.get() * 0.8) }))
  const body = useAnimatedStyle(() => {
    const p = fade.get()
    if (reduced) return { opacity: p, transform: [] }
    if (!grow) return { opacity: p, transform: [{ scale: 0.96 + 0.04 * p }] }
    /* grow-from-card: centre on the card and scale to its width at p = 0, identity at p = 1 */
    return {
      opacity: Math.min(1, p * 3),
      transform: [{ translateX: grow.x * (1 - p) }, { translateY: grow.y * (1 - p) }, { scale: grow.scale + (1 - grow.scale) * p }],
    }
  })

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, backdrop]} />
        <Animated.View style={[styles.fill, body]}>
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            scrollEnabled={!zoomed && media.length > 1}
            showsHorizontalScrollIndicator={false}
            style={styles.fill}
            /* The page (counter, decode window, the one live player) follows the finger: the page under the middle of the
               screen, on every scroll frame — and the web build, which sends no momentum events, stays in step too. */
            scrollEventThrottle={32}
            onScroll={e => settle(e.nativeEvent.contentOffset.x)}
            onMomentumScrollEnd={e => settle(e.nativeEvent.contentOffset.x)}
          >
            {media.map((m, i) => (
              <View key={i} style={{ width: win.width, height: win.height, paddingTop: insets.top, paddingBottom: insets.bottom }}>
                {window3.includes(i) ? (
                  <Page
                    item={m}
                    viewport={viewport}
                    active={i === page}
                    reduced={reduced}
                    drop={drop}
                    onZoom={z => { if (i === page) setZoomed(z) }}
                    onToggleChrome={() => setChrome(v => !v)}
                    onDismiss={close}
                    label={labelOf(i)}
                    resetKey={win.width}
                  />
                ) : null}
              </View>
            ))}
          </ScrollView>
        </Animated.View>

        {chrome && !zoomed ? (
          <>
            <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + 8 }]}>
              <Touchable
                onPress={close}
                feedback="scale"
                accessibilityLabel={tr('mediaLayout.viewer.close')}
                style={[styles.chip, { backgroundColor: c.overlayChip }]}
              >
                <Icon name="close" size={20} color={c.overlayText} />
              </Touchable>
              {media.length > 1 ? (
                <View style={[styles.counter, { backgroundColor: c.overlayChip }]} accessible accessibilityLabel={tr('mediaLayout.viewer.counter', { current: page + 1, total: media.length })}>
                  <Text variant="footnote" color={c.overlayText} caps={false}>{tr('mediaLayout.viewer.counter', { current: page + 1, total: media.length })}</Text>
                </View>
              ) : <View />}
              {canDownload && onDownload ? (
                <Touchable onPress={() => onDownload(page)} feedback="scale" accessibilityLabel="Save" style={[styles.chip, { backgroundColor: c.overlayChip }]}>
                  <Icon name="download" size={20} color={c.overlayText} />
                </Touchable>
              ) : <View style={styles.chipGap} />}
            </View>

            {item?.alt ? (
              <View pointerEvents="box-none" style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
                <Touchable
                  onPress={() => setShowAlt(v => !v)}
                  feedback="dim"
                  accessibilityRole="button"
                  accessibilityLabel={tr('mediaLayout.viewer.description')}
                  accessibilityState={{ expanded: showAlt }}
                  style={[styles.altBtn, { backgroundColor: c.overlayChip }]}
                >
                  <Text variant="footnote" color={c.overlayText} caps={false}>{tr('mediaLayout.viewer.description')}</Text>
                </Touchable>
                {showAlt ? (
                  <View style={[styles.altBox, { backgroundColor: c.overlayChip }]}>
                    <Text variant="footnote" color={c.overlayText} caps={false} style={{ writingDirection: contentDirection(item.alt, t.dir) }}>{item.alt}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  )
}

/* One page: a zoomable picture (or a video with the platform's controls). */
function Page({
  item, viewport, active, reduced, drop, onZoom, onToggleChrome, onDismiss, label, resetKey,
}: {
  item: LayoutMediaItem
  viewport: Size
  active: boolean
  reduced: boolean
  drop: SharedValue<number>
  onZoom: (zoomed: boolean) => void
  onToggleChrome: () => void
  onDismiss: () => void
  label: string
  /** Changes on rotation: the page drops its zoom. */
  resetKey?: number
}) {
  const mt = useMediaViewerText()
  const ratio = measureItem(toLayoutItem(item)).ratio
  const content = fitContent(viewport, ratio)
  /* The transform lives in shared values (read/written with get/set), never in refs: gesture callbacks fire outside
     render and the React Compiler forbids touching refs from closures built during it. */
  const scale = useSharedValue(1)
  const tx = useSharedValue(0)
  const ty = useSharedValue(0)
  const cur = useSharedValue<Transform>(IDENTITY)       // the committed transform
  const begin = useSharedValue<Transform>(IDENTITY)     // where the current gesture started
  const [zoomedHere, setZoomedHere] = React.useState(false)

  const show = (next: Transform, animate: boolean) => {
    cur.set(next)
    if (animate && !reduced) {
      scale.set(withSpring(next.scale, { damping: 22, stiffness: 240 }))
      tx.set(withSpring(next.x, { damping: 22, stiffness: 240 }))
      ty.set(withSpring(next.y, { damping: 22, stiffness: 240 }))
    } else {
      scale.set(next.scale)
      tx.set(next.x)
      ty.set(next.y)
    }
    const z = isZoomed(next.scale)
    setZoomedHere(z)
    onZoom(z)
  }

  /* leaving the page resets it, so coming back is not still zoomed */
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page leaving the viewport is an external event; resetting its zoom (and telling the pager) cannot be derived during render
    if (!active && cur.get().scale !== 1) show(IDENTITY, false)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps -- reset only when the page stops being the active one

  /* a rotation resets the zoom (the fitted size changed under it) */
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- rotation is an external event
    if (cur.get().scale !== 1 || cur.get().x !== 0 || cur.get().y !== 0) show(IDENTITY, false)
  }, [resetKey]) // eslint-disable-line react-hooks/exhaustive-deps -- reset only when the width changes

  /* Loading: the card's thumbnail at once, the full picture over it; a spinner only after 300 ms; Retry on failure. */
  const [attempt, setAttempt] = React.useState(0)
  const [loaded, setLoaded] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [slow, setSlow] = React.useState(false)
  React.useEffect(() => {
    if (loaded || failed || item.type === 'VIDEO') return
    const id = setTimeout(() => setSlow(true), 300)
    return () => clearTimeout(id)
  }, [loaded, failed, attempt, item.type])

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onBegin(() => { begin.set(cur.get()) })
    .onUpdate(e => {
      const focal = { x: e.focalX - viewport.width / 2, y: e.focalY - viewport.height / 2 }
      const next = pinchTransform(begin.get(), e.scale, focal, content, viewport)
      cur.set(next)
      scale.set(next.scale); tx.set(next.x); ty.set(next.y)
    })
    .onEnd(() => show(cur.get().scale < 1.02 ? IDENTITY : cur.get(), true))

  const panZoomed = Gesture.Pan()
    .runOnJS(true)
    .enabled(zoomedHere)
    .minPointers(1)
    .onBegin(() => { begin.set(cur.get()) })
    .onUpdate(e => {
      const b = begin.get()
      const moved = clampTranslate(b.scale, { x: b.x + e.translationX, y: b.y + e.translationY }, content, viewport)
      cur.set({ scale: b.scale, x: moved.x, y: moved.y })
      tx.set(moved.x); ty.set(moved.y)
    })

  /* not zoomed: a vertical drag dismisses; horizontal swipes belong to the pager */
  const panDismiss = Gesture.Pan()
    .runOnJS(true)
    .enabled(!zoomedHere)
    .activeOffsetY([-10, 10])
    .failOffsetX([-14, 14])
    .onUpdate(e => {
      ty.set(e.translationY)
      drop.set(dismissProgress(e.translationY, viewport.height))
    })
    .onEnd(e => {
      if (shouldDismiss(e.translationY, e.velocityY, cur.get().scale, viewport.height)) {
        onDismiss()
      } else {
        ty.set(reduced ? 0 : withSpring(0, { damping: 22, stiffness: 240 }))
        drop.set(reduced ? 0 : withTiming(0, { duration: 160 }))
      }
    })

  const double = Gesture.Tap().runOnJS(true).numberOfTaps(2).onEnd(e => {
    show(doubleTapTransform(cur.get(), { x: e.x - viewport.width / 2, y: e.y - viewport.height / 2 }, content, viewport), true)
  })
  const single = Gesture.Tap().runOnJS(true).numberOfTaps(1).onEnd(() => onToggleChrome())

  const composed = Gesture.Simultaneous(pinch, Gesture.Race(panZoomed, panDismiss), Gesture.Exclusive(double, single))

  const moving = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: scale.get() }],
  }))

  if (item.type === 'VIDEO') {
    /* ONE player alive: only the page on screen builds a player; a neighbour shows its poster. */
    return active
      ? <ViewerVideo item={item} active viewport={viewport} label={label} />
      : (
        <View style={[styles.fill, styles.center]} accessible accessibilityLabel={label}>
          {item.poster ? (
            <RemoteImage source={item.poster} placeholder={placeholderOf(item)} fallback="overlay" style={{ width: content.width, height: content.height }} contentFit="contain" accessible={false} />
          ) : null}
          <View style={styles.playMark}><Icon name="play" size={28} color="#FFFFFF" filled /></View>
        </View>
      )
  }

  const url = pickImageUrl(item.variants, 'full', item.url || '')
  /* the copy already on screen in the card (feed/thumb variant): shown at once while the full picture loads */
  const thumb = pickImageUrl(item.variants, 'feed', '') || pickImageUrl(item.variants, 'thumb', '')
  const placeholder = thumb && thumb !== url ? { uri: thumb } : placeholderOf(item)
  return (
    <GestureDetector gesture={composed}>
      <View style={[styles.fill, styles.center]} accessible accessibilityLabel={label} accessibilityHint={undefined}>
        <Animated.View style={[{ width: content.width, height: content.height }, moving]}>
          <RemoteImage
            key={attempt}
            source={url}
            placeholder={placeholder}
            placeholderContentFit="contain"
            fallback="hidden"
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            transition={reduced ? 0 : 150}
            cachePolicy="memory-disk"
            recyclingKey={`${url}#${attempt}`}
            accessible={false}
            onLoad={() => { setLoaded(true); setSlow(false) }}
            onError={() => { setFailed(true); setSlow(false) }}
          />
        </Animated.View>
        {slow && !loaded && !failed ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
        {failed ? (
          <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="box-none">
            <View style={styles.errorBox}>
              <Text variant="footnote" color="#FFFFFF" caps={false} style={styles.centerText}>{mt('mediaViewer.loadFailed')}</Text>
              <Touchable
                onPress={() => { setFailed(false); setLoaded(false); setAttempt(a => a + 1) }}
                feedback="scale"
                accessibilityRole="button"
                accessibilityLabel={mt('mediaViewer.retry')}
                style={styles.retry}
              >
                <Text variant="subhead" color="#FFFFFF" caps={false} weight="600">{mt('mediaViewer.retry')}</Text>
              </Touchable>
            </View>
          </View>
        ) : null}
      </View>
    </GestureDetector>
  )
}

function ViewerVideo({ item, active, viewport, label }: { item: LayoutMediaItem; active: boolean; viewport: Size; label: string }) {
  /* HLS first when the pipeline made one, the progressive file otherwise (same choice as the feed's player). */
  const player = useVideoPlayer(bestPlayableUrl(item) || '', p => { p.loop = false })
  React.useEffect(() => {
    try { if (active) player.play(); else player.pause() } catch { /* released */ }
  }, [active, player])
  const content = fitContent(viewport, measureItem(toLayoutItem(item)).ratio)
  return (
    <View style={[styles.fill, styles.center]} accessible accessibilityLabel={label}>
      <VideoView player={player} style={{ width: content.width, height: content.height }} contentFit="contain" nativeControls allowsPictureInPicture />
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', top: 0, start: 0, end: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  chip: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chipGap: { width: 44, height: 44 },
  counter: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  bottom: { position: 'absolute', bottom: 0, start: 0, end: 0, alignItems: 'flex-start', paddingHorizontal: 12, gap: 8 },
  altBtn: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  altBox: { borderRadius: 12, padding: 12, maxWidth: '100%' },
  playMark: { position: 'absolute', width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8,14,22,0.6)' },
  errorBox: { alignItems: 'center', gap: 12, paddingHorizontal: 24 },
  centerText: { textAlign: 'center' },
  retry: { minHeight: 44, minWidth: 96, borderRadius: 22, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)' },
})
