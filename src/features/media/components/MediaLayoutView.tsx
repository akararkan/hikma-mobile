/* =========================================================
   MediaLayoutView — THE renderer for a post's media (create-flow brief §6.6).

   The composer preview, the real feed card, the post detail and the profile
   tile all draw through this one component and the one pure function behind it
   (resolveMediaLayout), so what the author previews is what followers see.

   · Reserves the exact box before any byte arrives (no layout shift): until the
     container is measured it renders an `aspectRatio` box computed from the same
     function at the 390 px reference width.
   · SINGLE   one cell: ORIGINAL / FIT / FILL / EXPAND / PAN.
   · CAROUSEL swipe pager with THE page dots (shared/ui MediaDots, inside the
              media, following the finger live) and a "2/5" chip for 5+
              items, a ±1 decode window (an album never pays ten decodes
              for one visible page). SPLIT is a carousel of slices of one
              picture.
   · GRID / MOSAIC  tiles at fixed positions, "+N" on the last mosaic tile and
              the multi-media mark at the top end.
   · Every mode's indicator is declared in shared/lib/mediaLayoutIndicators.
   · Tap → THE full-screen viewer (openMediaViewer, features/media/viewer)
     unless `onOpen` is supplied. Only approved items open.
   · Posts with no `layout` and no known size keep their old renderer:
     PostMedia only routes here when the server sent layout data.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { Text, Touchable } from '@/shared/ui'
import { MediaCountChip, MediaDots, MediaNavButtons, MultiMediaBadge } from '@/shared/ui/MediaDots'
import { indicatorFor } from '@/shared/lib/mediaLayoutIndicators'
import {
  resolveMediaLayout, type Focal, type LayoutOptions, type LayoutResult,
} from '@/shared/lib/mediaLayout'
import { useCarouselMirrored } from '@/shared/hooks/useCarouselMirrored'
import { offsetForPage, pageFromOffset } from '@/shared/lib/carouselRtl'
import { optionsFromServer, toLayoutItems, type LayoutMediaItem } from '@/features/media/lib/layoutItems'
import { MediaCell } from '@/features/media/components/MediaCell'
import { openMediaViewer, useMediaViewerOpen } from '@/features/media/viewer/mediaViewerBus'
import { mayAutoPlayVideos } from '@/features/media/services/mediaPrefs'

/* Carousel scroll offsets in RTL are decided by shared/lib/carouselRtl.ts (read from the React Native 0.86 sources):
   Android reports the raw physical offset (the first page sits at the MAX offset); iOS and web report it from the
   leading edge. `useCarouselMirrored()` resolves it for the current layout direction and platform. */

export interface MediaLayoutViewProps {
  media: readonly LayoutMediaItem[]
  /** The server's `layout` block (mode, frameMode, arrangement). Composer previews pass `options` instead. */
  layout?: { mode?: string | null; frameMode?: string | null; arrangement?: string | null } | null
  /** Overrides (an unsaved choice in the composer). Same names as the server's. */
  options?: Pick<LayoutOptions, 'option' | 'mode' | 'frameMode' | 'features' | 'gap' | 'arrangement'> | null
  /** Fixed width (composer preview); otherwise measured from the parent. */
  width?: number
  viewportHeight?: number
  /** True only for the single most-visible card in a list: its first video may autoplay. */
  autoplay?: boolean
  muted?: boolean
  onToggleMute?: () => void
  /** Tap on a cell. Default: open the full-screen viewer at that item. */
  onOpen?: (index: number) => void
  onLongPress?: () => void
  /** Composer: FILL cells can be dragged to reposition. */
  onFocalChange?: (itemIndex: number, focal: Focal) => void
  /** Composer: warn about tiny pictures, offer "Share as a Reel". */
  showWarnings?: boolean
  onSuggestReel?: () => void
  /** Keys the pager/page state to the post, so a recycled list cell never opens on the previous album's page. */
  recyclingKey: string
  radius?: number
  style?: StyleProp<ViewStyle>
  /** The container must not clip (composer repositioning shows the cropped-out part beyond the frame). */
  overflowVisible?: boolean
}

const REFERENCE_WIDTH = 390

export function MediaLayoutView(props: MediaLayoutViewProps) {
  const {
    media, layout, options, width, viewportHeight, autoplay = false, muted = true, onToggleMute, onOpen, onLongPress,
    onFocalChange, showWarnings, onSuggestReel, recyclingKey, radius = 8, style, overflowVisible,
  } = props
  const t = useTheme()
  const win = useWindowDimensions()
  const { t: tr } = useTranslation()
  const [measured, setMeasured] = React.useState(0)
  const rootRef = React.useRef<View>(null)

  const items = React.useMemo(() => toLayoutItems(media), [media])
  const rtl = t.dir === 'rtl'
  const opts = React.useMemo<LayoutOptions>(() => ({
    ...optionsFromServer(layout),
    ...options,
    viewportHeight: viewportHeight ?? win.height,
    rtl,
  }), [layout, options, viewportHeight, win.height, rtl])

  const W = width ?? measured
  const reserved = React.useMemo(() => resolveMediaLayout(items, opts, REFERENCE_WIDTH), [items, opts])
  const res = React.useMemo(() => (W > 0 ? resolveMediaLayout(items, opts, W) : null), [items, opts, W])

  const reducedMotion = t.prefs.reducedMotion
  /* One player alive: the card's video pauses while the full-screen viewer is up. */
  const viewerOpen = useMediaViewerOpen()
  const canPlay = autoplay && !viewerOpen && !reducedMotion && mayAutoPlayVideos()

  /* Tapping a card opens THE viewer FROM it: the bus measures the card in window coordinates (the viewer grows out of
     that rectangle and shrinks back into it; if measuring fails it simply fades in). Not-approved items do not open. */
  const open = (i: number) => {
    if (onOpen) { onOpen(i); return }
    openMediaViewer(media, i, { from: rootRef.current })
  }

  if (!items.length) return null

  return (
    <View
      ref={rootRef}
      collapsable={false}
      style={[{ width: width ?? '100%' }, style]}
      onLayout={width ? undefined : e => setMeasured(Math.round(e.nativeEvent.layout.width))}
    >
      {res ? (
        <Frame
          res={res}
          media={media}
          radius={radius}
          recyclingKey={recyclingKey}
          playing={canPlay}
          muted={muted}
          onToggleMute={onToggleMute}
          onOpen={open}
          onLongPress={onLongPress}
          onFocalChange={onFocalChange}
          showWarnings={showWarnings}
          overflowVisible={overflowVisible}
        />
      ) : (
        /* reserved box: same function, reference width — the card is the right height before it is measured */
        <View style={{ width: '100%', aspectRatio: reserved.frameRatio || 1, borderRadius: radius, backgroundColor: media[0]?.dominantColor || '#000' }} />
      )}

      {res?.suggestReel && showWarnings && onSuggestReel ? (
        <Touchable onPress={onSuggestReel} feedback="dim" accessibilityRole="button" style={styles.reelHint}>
          <Text variant="footnote" tone="accent" caps={false}>{tr('mediaLayout.reelSuggestion')}</Text>
        </Touchable>
      ) : null}
    </View>
  )
}

/* ---------------------------------------------------------
   The frame: picks the arrangement for the resolved mode.
   --------------------------------------------------------- */

interface FrameProps {
  res: LayoutResult
  media: readonly LayoutMediaItem[]
  radius: number
  recyclingKey: string
  playing: boolean
  muted: boolean
  onToggleMute?: () => void
  onOpen: (i: number) => void
  onLongPress?: () => void
  onFocalChange?: (itemIndex: number, focal: Focal) => void
  showWarnings?: boolean
  overflowVisible?: boolean
}

function Frame({ res, media, radius, recyclingKey, playing, muted, onToggleMute, onOpen, onLongPress, onFocalChange, showWarnings, overflowVisible }: FrameProps) {
  const box = { width: res.frameWidth, height: res.frameHeight, alignSelf: 'center' as const, borderRadius: radius, overflow: overflowVisible ? ('visible' as const) : ('hidden' as const) }
  const itemOf = (itemIndex: number) => media[itemIndex] ?? media[0]!

  const indicator = indicatorFor(res.mode)

  if (indicator === 'dots') {
    return (
      <Carousel
        res={res}
        media={media}
        box={box}
        recyclingKey={recyclingKey}
        playing={playing}
        muted={muted}
        onToggleMute={onToggleMute}
        onOpen={onOpen}
        onLongPress={onLongPress}
        onFocalChange={onFocalChange}
        showWarnings={showWarnings}
      />
    )
  }

  if (indicator === 'plusN') {
    return (
      <View style={box}>
        {res.cells.map(cell => (
          <View key={cell.index} style={{ position: 'absolute', left: cell.rect.x, top: cell.rect.y, width: cell.rect.width, height: cell.rect.height, overflow: 'hidden' }}>
            <MediaCell
              cell={{ ...cell, rect: { ...cell.rect, x: 0, y: 0 } }}
              item={itemOf(cell.itemIndex)}
              index={cell.itemIndex}
              total={res.mode === 'MOSAIC' ? media.length : res.cells.length}
              playing={playing && res.autoplayCell === cell.index}
              muted={muted}
              onToggleMute={onToggleMute}
              onFocalChange={onFocalChange ? f => onFocalChange(cell.itemIndex, f) : undefined}
              showWarnings={showWarnings}
              recyclingKey={recyclingKey}
              onPress={() => onOpen(cell.itemIndex)}
              onLongPress={onLongPress}
              opensViewer
            />
          </View>
        ))}
        <MultiMediaBadge count={media.length} />
      </View>
    )
  }

  // SINGLE
  const cell = res.cells[0]
  if (!cell) return null
  return (
    <View style={box}>
      <MediaCell
        cell={cell}
        item={itemOf(0)}
        index={0}
        total={1}
        playing={playing && res.autoplayCell === 0}
        muted={muted}
        onToggleMute={onToggleMute}
        onFocalChange={onFocalChange ? f => onFocalChange(0, f) : undefined}
        showWarnings={showWarnings}
        recyclingKey={recyclingKey}
        onPress={() => onOpen(0)}
        onLongPress={onLongPress}
        dimOutside={!!onFocalChange}
        opensViewer
      />
    </View>
  )
}

/* ---------------------------------------------------------
   The in-card pager. Discipline for a recycled row (as the old FeedMediaCarousel):
   · ONE fixed box for every page — mixed ratios never change the card's height mid-swipe;
   · ±1 decode window;
   · page state keyed to the POST, scrolled home imperatively.
   --------------------------------------------------------- */

function Carousel({ res, media, box, recyclingKey, playing, muted, onToggleMute, onOpen, onLongPress, onFocalChange, showWarnings }: Omit<FrameProps, 'radius' | 'overflowVisible'> & { box: ViewStyle }) {
  const { t: tr } = useTranslation()
  const scroller = React.useRef<ScrollView>(null)
  const mirrored = useCarouselMirrored()
  const count = res.cells.length
  const w = res.frameWidth

  const [state, setState] = React.useState({ key: recyclingKey, page: 0 })
  if (state.key !== recyclingKey) setState({ key: recyclingKey, page: 0 })
  const page = Math.min(state.page, count - 1)

  /* Back to the FIRST page: x = 0 in LTR/iOS/web, the max offset on Android RTL. Also re-applied when the width or
     the page count changes, so a rotation never strands the pager between pages. */
  React.useEffect(() => { scroller.current?.scrollTo({ x: offsetForPage(0, w, count, mirrored), animated: false }) }, [recyclingKey, w, count, mirrored])

  const split = res.option === 'SPLIT'

  return (
    <View>
      <View style={box}>
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={count > 1}
          /* The active dot follows the finger: the page under the frame's middle, on every scroll frame. */
          scrollEventThrottle={32}
          onScroll={e => {
            const next = pageFromOffset(e.nativeEvent.contentOffset.x, w, count, mirrored)
            setState(s => (s.page === next ? s : { ...s, page: next }))
          }}
          accessibilityLabel={tr('mediaLayout.page', { current: page + 1, total: count })}
        >
          {res.cells.map((cell, i) => {
            const item = media[cell.itemIndex] ?? media[0]!
            return (
              <MediaCell
                key={`${cell.index}`}
                cell={cell}
                item={item}
                index={i}
                total={count}
                live={Math.abs(i - page) <= 1}
                playing={playing && i === page && cell.kind === 'VIDEO'}
                muted={muted}
                onToggleMute={onToggleMute}
                onFocalChange={onFocalChange ? f => onFocalChange(cell.itemIndex, f) : undefined}
                showWarnings={showWarnings}
                recyclingKey={recyclingKey}
                onPress={() => onOpen(split ? 0 : cell.itemIndex)}
                onLongPress={onLongPress}
                opensViewer
              />
            )
          })}
        </ScrollView>
        {/* Drawn from the COUNT, inside the media: there at first paint, nothing moves when pictures arrive. */}
        <MediaDots count={count} active={page} />
        <MediaCountChip count={count} active={page} />
        <MediaNavButtons count={count} active={page} onGo={i => {
          setState(s => ({ ...s, page: i }))
          scroller.current?.scrollTo({ x: offsetForPage(i, w, count, mirrored), animated: true })
        }} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  reelHint: { alignSelf: 'flex-start', paddingVertical: 8 },
})
