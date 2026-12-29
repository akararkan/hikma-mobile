/* =========================================================
   MediaCell — draws ONE cell of a resolved media layout
   (src/shared/lib/mediaLayout.ts → LayoutCell).

   The resolver already decided everything geometric: where the whole source
   sits inside the cell (`cell.image`), what part shows (`cell.visible`) and
   whether a blurred backdrop fills empty sides. This component only paints:

     · the reserved box first (dominant colour + ThumbHash/BlurHash), so the
       frame never changes size when bytes arrive (no layout shift);
     · the picture at its true shape — `contentFit="cover"` on a rect that
       already has the source's ratio, so it can never stretch;
     · FIT / EXPAND: a blurred copy of the same picture behind the bars;
     · EXPAND: a soft fade + "See full image" when it was shortened;
     · PAN: a sideways scroller with a position bar;
     · FILL in the composer: drag to reposition, the cropped-out part dimmed;
     · VIDEO: poster, play badge, duration, and — only when `playing` — the
       decoder-holding leaf (mounted for ONE cell at a time).

   Directions: the cell lays out in physical px (`direction: 'ltr'`), because
   the resolver's rects are physical and already mirrored for RTL where that
   matters (grid tiles). Text and chrome use logical `start/end`.
   ========================================================= */
import React from 'react'
import { PixelRatio, ScrollView, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { VideoView, useVideoPlayer } from 'expo-video'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { Icon, Text, Touchable } from '@/shared/ui'
import { pickImageUrl, placeholderOf } from '@/shared/lib/imageVariants'
import { focalAfterDrag, panProgress, type Focal, type LayoutCell } from '@/shared/lib/mediaLayout'
import { cellLabel, variantUseFor, type LayoutMediaItem } from '@/features/media/lib/layoutItems'
import { WithheldMedia } from '@/features/media/components/WithheldMedia'
import { useMediaViewerText } from '@/shared/lib/useMediaViewerText'
import { viewerSlice } from '@/features/media/lib/viewerItems'

export interface MediaCellProps {
  cell: LayoutCell
  item: LayoutMediaItem
  /** Index of this cell and the total, for the accessible label. */
  index: number
  total: number
  /** The decode budget allows this cell to hold a bitmap (±1 in a carousel). */
  live?: boolean
  /** This cell's video is the one that plays right now. */
  playing?: boolean
  muted?: boolean
  onToggleMute?: () => void
  /** Composer: dragging a FILL cell repositions it. */
  onFocalChange?: (focal: Focal) => void
  /** Composer: warn about tiny pictures. */
  showWarnings?: boolean
  recyclingKey: string
  onPress?: () => void
  onLongPress?: () => void
  style?: StyleProp<ViewStyle>
  /** Draw the cropped-out part dimmed (only while repositioning). */
  dimOutside?: boolean
  /** A tap opens the full-screen viewer: the label says so ("Open photo 2 of 5"). */
  opensViewer?: boolean
}

const BACKDROP_BLUR = 28

function clock(ms: number | null | undefined, sec: number | null | undefined): string | null {
  const total = ms != null ? Math.round(ms / 1000) : sec != null ? Math.round(sec) : null
  if (total == null || total <= 0) return null
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function MediaCell({
  cell, item, index, total, live = true, playing = false, muted = true, onToggleMute, onFocalChange, showWarnings,
  recyclingKey, onPress, onLongPress, style, dimOutside, opensViewer,
}: MediaCellProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const mt = useMediaViewerText()
  const [retry, setRetry] = React.useState(0)
  const [panX, setPanX] = React.useState(cell.pan?.initialOffset ?? 0)

  const video = item.type === 'VIDEO'
  const { rect, image } = cell
  const dpr = PixelRatio.get()
  // The rendition follows the pixels this cell can actually show — the PICTURE's width, not just the cell's.
  const url = video
    ? (item.poster || item.url || '')
    : pickImageUrl(item.variants, variantUseFor(Math.max(image.width, rect.width) * dpr), item.url || '')
  const ground = item.dominantColor || '#000'
  /* Only an item that WILL open says "Open …" (a pending or withheld one stays a plain picture). */
  const willOpen = !!opensViewer && !!onPress && viewerSlice([item], 0) != null
  const label = willOpen && !item.alt
    ? (total > 1
      ? mt(video ? 'mediaViewer.openVideo' : 'mediaViewer.openPhoto', { current: index + 1, total })
      : mt(video ? 'mediaViewer.openOneVideo' : 'mediaViewer.openOnePhoto'))
    : cellLabel(item, index, total, { photo: tr('mediaLayout.photo'), video: tr('mediaLayout.video'), of: tr('mediaLayout.of') })
  const duration = video ? clock(item.durationMs, item.durationSeconds) : null

  /* A dead URL (moderation deleted it) gets a tap-to-retry plate instead of a stuck placeholder. The key remounts
     RemoteImage, which resets its source-keyed failure state. */
  const dead = (uri: string) => (
    <Touchable
      onPress={() => setRetry(n => n + 1)}
      feedback="dim"
      accessibilityLabel={tr('mediaLayout.retry')}
      style={[StyleSheet.absoluteFill, styles.deadPlate, { backgroundColor: c.surfaceSunken }]}
      key={uri}
    >
      <Icon name="refresh" size={22} color={c.textMuted} />
      <Text variant="micro" tone="muted" caps={false}>{tr('mediaLayout.retry')}</Text>
    </Touchable>
  )

  const picture = (extra?: StyleProp<ImageStyle>, opacity?: number) => (
    <RemoteImage
      key={`${recyclingKey}:${retry}`}
      source={url}
      placeholder={placeholderOf(item)}
      fallback="overlay"
      deadFallback={dead}
      style={[styles.abs, { left: image.x, top: image.y, width: image.width, height: image.height, opacity }, extra]}
      contentFit="cover"
      transition={150}
      cachePolicy="memory-disk"
      recyclingKey={`${recyclingKey}:${index}`}
      accessible={false}
    />
  )

  const repositioning = !!onFocalChange && cell.fit === 'FILL'
  const startVisible = useSharedValue(cell.visible)     // a shared value, not a ref: gesture callbacks fire outside render
  const drag = Gesture.Pan()
    .enabled(repositioning)
    .runOnJS(true)
    .onBegin(() => { startVisible.set(cell.visible) })
    .onUpdate(e => {
      onFocalChange?.(focalAfterDrag(startVisible.get(), { width: rect.width, height: rect.height }, e.translationX, e.translationY))
    })

  /* ---- quarantined media: a quiet tile, never a URL ---- */
  if (item.withheld) {
    return (
      <View style={[{ width: rect.width, height: rect.height }, style]}>
        <WithheldMedia assetId={item.assetId} ratio={rect.width / Math.max(1, rect.height)} radius={0} style={StyleSheet.absoluteFill} />
      </View>
    )
  }

  const frame = (
    <View style={[{ width: rect.width, height: rect.height, direction: 'ltr' }, style]} pointerEvents="box-none">
      {/* the reserved box: its colour is on screen before any byte arrives */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: ground }]} />

      {live ? (
        <>
          {cell.backdrop ? (
            <>
              <Image
                source={url}
                placeholder={placeholderOf(item)}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                blurRadius={BACKDROP_BLUR}
                cachePolicy="memory-disk"
                recyclingKey={`${recyclingKey}:${index}:bd`}
                accessible={false}
              />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.18)' }]} />
            </>
          ) : null}

          {cell.pan ? (
            <PanScroller cell={cell} onOffset={setPanX} initial={cell.pan.initialOffset}>
              {picture({ left: 0, top: 0 })}
            </PanScroller>
          ) : repositioning && dimOutside ? (
            <>
              {/* the cropped-out part, dimmed, extends beyond the frame */}
              {picture(undefined, 0.35)}
              <View style={[StyleSheet.absoluteFill, styles.clip]}>{picture()}</View>
            </>
          ) : (
            picture()
          )}

          {playing ? <LayoutVideo url={item.url || ''} muted={muted} image={image} cell={cell} /> : null}
        </>
      ) : null}

      {cell.fade ? (
        <>
          <View style={styles.fade} pointerEvents="none">
            <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} style={StyleSheet.absoluteFill} />
          </View>
          <View style={[styles.seeFull, { backgroundColor: c.overlayChip }]} pointerEvents="none">
            <Text variant="micro" color={c.overlayText} caps={false}>{tr('mediaLayout.seeFull')}</Text>
          </View>
        </>
      ) : null}

      {cell.pan ? <PanBar progress={panProgress(panX, cell.pan.maxOffset)} /> : null}

      {video ? (
        <>
          {!playing ? (
            <View style={styles.center} pointerEvents="none">
              <View style={[styles.playBadge, { backgroundColor: c.overlayChip }]}>
                <Icon name="play" size={20} color={c.overlayText} filled />
              </View>
            </View>
          ) : null}
          {duration ? (
            <View style={[styles.duration, { backgroundColor: c.overlayChip }]} pointerEvents="none">
              <Text variant="micro" color={c.overlayText} caps={false}>{duration}</Text>
            </View>
          ) : null}
          {playing && onToggleMute ? (
            <Touchable
              onPress={onToggleMute}
              feedback="scale"
              accessibilityLabel={muted ? 'Unmute' : 'Mute'}
              style={[styles.speaker, { backgroundColor: c.overlayChip }]}
            >
              <Icon name={muted ? 'mute' : 'volume'} size={16} color={c.overlayText} />
            </Touchable>
          ) : null}
        </>
      ) : null}

      {cell.plus ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: 'rgba(0,0,0,0.5)' }]} pointerEvents="none">
          <Text variant="title2" color={c.overlayText} caps={false}>{tr('mediaLayout.more', { count: cell.plus })}</Text>
        </View>
      ) : null}

      {showWarnings && cell.tiny ? (
        <View style={[styles.tiny, { backgroundColor: c.overlayChip }]} pointerEvents="none">
          <Text variant="micro" color={c.overlayText} caps={false}>{tr('mediaLayout.tinyWarning')}</Text>
        </View>
      ) : null}
    </View>
  )

  const body = repositioning ? <GestureDetector gesture={drag}>{frame}</GestureDetector> : frame

  return (
    <Touchable
      onPress={onPress}
      onLongPress={onLongPress}
      feedback="none"
      noAutoHitSlop
      disabled={!onPress && !onLongPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      accessibilityHint={onPress ? tr('mediaLayout.viewer.zoomHint') : undefined}
      style={styles.touch}
    >
      {body}
    </Touchable>
  )
}

/* The sideways scroller of a PAN cell. Physical px: the wrapper is forced LTR so the offset maths holds in RTL. */
function PanScroller({ cell, onOffset, initial, children }: { cell: LayoutCell; onOffset: (x: number) => void; initial: number; children: React.ReactNode }) {
  const ref = React.useRef<ScrollView>(null)
  React.useEffect(() => {
    // contentOffset is iOS-only; Android needs the imperative scroll. Runs again when the author moves the focal point.
    ref.current?.scrollTo({ x: initial, y: 0, animated: false })
  }, [initial])
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentOffset={{ x: initial, y: 0 }}
      scrollEventThrottle={32}
      onScroll={e => onOffset(e.nativeEvent.contentOffset.x)}
      style={StyleSheet.absoluteFill}
      contentContainerStyle={{ width: cell.pan!.contentWidth, height: cell.rect.height }}
      nestedScrollEnabled
    >
      {children}
    </ScrollView>
  )
}

/* "Where am I in this wide picture" — a thin bar, so the swipe is discoverable without relying on colour alone. */
function PanBar({ progress }: { progress: number }) {
  const t = useTheme()
  const trackW = 56
  return (
    <View style={[styles.panTrack, { backgroundColor: t.colors.overlayChip }]} pointerEvents="none">
      <View style={{ width: 16, height: 3, borderRadius: 2, marginStart: (trackW - 16) * progress, backgroundColor: t.colors.overlayText }} />
    </View>
  )
}

/* The decoder-holding leaf, mounted ONLY for the cell that plays: unmounting releases the decoder and the poster
   underneath keeps the frame painted, so the swap is invisible. Muted, looping, no native controls (the viewer owns those). */
function LayoutVideo({ url, muted, image, cell }: { url: string; muted: boolean; image: LayoutCell['image']; cell: LayoutCell }) {
  const player = useVideoPlayer(url, p => { p.loop = true; p.muted = true })
  const [progress, setProgress] = React.useState(0)
  React.useEffect(() => { try { player.play() } catch { /* released mid-effect */ } }, [player])
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- expo-video players are imperative native handles; assigning a property is their documented API
    try { player.muted = muted } catch { /* released */ }
  }, [muted, player])
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- expo-video players are imperative native handles; assigning a property is their documented API
    try { player.timeUpdateEventInterval = 0.5 } catch { /* released */ }
    const sub = player.addListener('timeUpdate', e => {
      const d = player.duration
      if (d > 0) setProgress(Math.min(1, e.currentTime / d))
    })
    return () => { try { sub.remove() } catch { /* released */ } }
  }, [player])
  const t = useTheme()
  return (
    <>
      <VideoView
        player={player}
        style={[styles.abs, { left: image.x, top: image.y, width: image.width, height: image.height }]}
        contentFit={cell.fit === 'FILL' ? 'cover' : 'contain'}
        nativeControls={false}
        allowsPictureInPicture={false}
      />
      <View style={styles.progressTrack} pointerEvents="none">
        <View style={{ width: `${Math.round(progress * 100)}%`, height: '100%', backgroundColor: t.colors.overlayText, opacity: 0.9 }} />
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  touch: { alignSelf: 'flex-start' },
  abs: { position: 'absolute' },
  clip: { overflow: 'hidden' },
  center: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' },
  playBadge: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  duration: { position: 'absolute', bottom: 8, end: 8, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  speaker: { position: 'absolute', bottom: 8, start: 8, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  fade: { position: 'absolute', start: 0, end: 0, bottom: 0, height: 72 },
  seeFull: { position: 'absolute', alignSelf: 'center', bottom: 10, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
  tiny: { position: 'absolute', top: 8, start: 8, end: 8, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  panTrack: { position: 'absolute', bottom: 8, alignSelf: 'center', width: 56, height: 5, borderRadius: 3, justifyContent: 'center' },
  progressTrack: { position: 'absolute', start: 0, end: 0, bottom: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.25)' },
  deadPlate: { alignItems: 'center', justifyContent: 'center', gap: 4 },
})
