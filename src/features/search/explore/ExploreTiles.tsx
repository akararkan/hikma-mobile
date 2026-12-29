/* =========================================================
   Explore — the grid tiles.

   One square cell is the unit. A tile's box is fixed by the layout
   (explorePlan.blockHeight), so the picture arriving can never move
   anything: the ThumbHash / BlurHash / dominant colour paints inside
   the box first, the image fades over it.

   Badges are glyphs on a dark translucent plate over a bottom scrim,
   so they read on a white sky and on a black night alike:
     · play  — video / reel      · gallery — more than one picture
     · eye + count — views (videos)      · m:ss — duration (the big tile)

   The BIG tile of a feature block may play a muted, looping preview
   while ≥ 60% of its block is on screen — ONE at a time (the list
   decides which; this file only renders what it is told), never under
   reduced motion or "don't auto-play videos".
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { withAlpha } from '@/shared/theme/colors'
import { placeholderOf } from '@/shared/lib/imageVariants'
import { Icon, Skeleton, Text, Touchable, formatCount } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import {
  cellSize, formatDuration, isFeature, tileLabel,
  type ExploreTile, type TileBlock,
} from '@/features/search/explore/explorePlan'

/* 2026-12-25: a softer grid — rounded tiles with a little air between them and a margin at the screen edge,
   instead of hard squares touching edge to edge. */
export const GRID_GAP = 4
/** The grid's margin at each screen edge. */
export const GRID_PAD = 6
export const TILE_RADIUS = 12

interface TileProps {
  tile: ExploreTile
  width: number
  height: number
  /** The big tile of a feature block: shows the duration and may host the preview. */
  big?: boolean
  /** This tile is the one featured preview right now. */
  playing?: boolean
  radius?: number
  /** Show "@handle" under the picture (the reels shelf). */
  showHandle?: boolean
  onOpen: (tile: ExploreTile) => void
}

export const MediaTile = React.memo(function MediaTile({ tile, width, height, big, playing, radius = 0, showHandle, onOpen }: TileProps) {
  const t = useTheme()
  const c = t.colors
  const video = tile.isVideo || tile.contentType === 'REEL'
  const multi = !video && tile.multi > 1
  const showViews = video && tile.views > 0
  const showDuration = !!tile.durationMs && (big || showHandle)
  const scrim = showViews || showDuration || showHandle
  const focus = tile.focal ? { left: `${Math.round(tile.focal.x * 100)}%`, top: `${Math.round(tile.focal.y * 100)}%` } as const : undefined

  return (
    <Touchable
      onPress={() => onOpen(tile)}
      feedback="dim"
      noAutoHitSlop
      accessibilityLabel={tileLabel(tile, formatCount)}
      accessibilityRole="button"
      style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: tile.dominantColor || c.surfaceSunken }}
    >
      <RemoteImage
        source={tile.imageUrl}
        placeholder={placeholderOf(tile)}
        contentFit="cover"
        contentPosition={focus}
        transition={t.prefs.reducedMotion ? 0 : 160}
        recyclingKey={tile.key}
        style={StyleSheet.absoluteFill}
      />
      {playing && tile.previewUrl ? <FeaturedPreview url={tile.previewUrl} /> : null}

      {scrim ? (
        <LinearGradient
          pointerEvents="none"
          colors={['transparent', withAlpha('#000000', 0.55)]}
          style={styles.scrim}
        />
      ) : null}

      {video || multi ? (
        <View pointerEvents="none" style={[styles.glyphPlate, { backgroundColor: withAlpha('#000000', 0.5) }]}>
          <Icon name={video ? 'play' : 'gallery'} size={12} color={c.overlayText} filled={video} />
        </View>
      ) : null}

      {showViews || showDuration ? (
        <View pointerEvents="none" style={styles.metaRow}>
          {showViews ? (
            <View style={styles.meta}>
              <Icon name="eye" size={12} color={c.overlayText} />
              <Text variant="micro" color={c.overlayText} caps={false}>{formatCount(tile.views)}</Text>
            </View>
          ) : <View />}
          {showDuration ? (
            <Text variant="micro" color={c.overlayText} caps={false}>{formatDuration(tile.durationMs as number)}</Text>
          ) : null}
        </View>
      ) : null}

      {showHandle && tile.authorHandle ? (
        <View pointerEvents="none" style={styles.handleRow}>
          {/* The handle is one isolated left-to-right run so the @ stays attached in RTL. */}
          <Text variant="footnote" color={c.overlayText} numberOfLines={1} caps={false} align="ui">
            {`⁦@${tile.authorHandle}⁩`}
          </Text>
        </View>
      ) : null}
    </Touchable>
  )
})

/** The muted looping preview. Mounted ONLY for the featured tile; fades in once the first frame is playing. */
function FeaturedPreview({ url }: { url: string }) {
  const [ready, setReady] = React.useState(false)
  const player = useVideoPlayer({ uri: url }, p => { p.muted = true; p.loop = true; p.play() })
  React.useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying }: { isPlaying: boolean }) => { if (isPlaying) setReady(true) })
    return () => sub.remove()
  }, [player])
  return (
    <VideoView
      player={player}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
    />
  )
}

/* ---------- blocks ---------- */

interface BlockProps {
  block: TileBlock
  width: number
  featuredKey: string | null
  onOpen: (tile: ExploreTile) => void
}

export const MosaicBlock = React.memo(function MosaicBlock({ block, width: outer, featuredKey, onOpen }: BlockProps) {
  const width = outer - GRID_PAD * 2
  const cell = cellSize(width, GRID_GAP)
  const [a, b, c2] = block.tiles

  if (!isFeature(block.kind)) {
    return (
      <View style={styles.block}>
        <View style={[styles.row, { width, gap: GRID_GAP, height: cell }]}>
          {block.tiles.map(tl => <MediaTile key={tl.key} tile={tl} width={cell} height={cell} radius={TILE_RADIUS} onOpen={onOpen} />)}
        </View>
      </View>
    )
  }
  const bigSize = cell * 2 + GRID_GAP
  /* `row-reverse` puts the big tile on the END side; RN mirrors both directions in RTL, so "start / end" stay true. */
  return (
    <View style={styles.block}>
      <View style={[block.kind === 'FEATURE_END' ? styles.rowReverse : styles.row, { width, gap: GRID_GAP, height: bigSize }]}>
        <MediaTile tile={a} width={bigSize} height={bigSize} radius={TILE_RADIUS} big showHandle playing={featuredKey === a.key} onOpen={onOpen} />
        <View style={{ gap: GRID_GAP, width: cell }}>
          {b ? <MediaTile tile={b} width={cell} height={cell} radius={TILE_RADIUS} onOpen={onOpen} /> : <View style={{ width: cell, height: cell }} />}
          {c2 ? <MediaTile tile={c2} width={cell} height={cell} radius={TILE_RADIUS} onOpen={onOpen} /> : <View style={{ width: cell, height: cell }} />}
        </View>
      </View>
    </View>
  )
})

/** Same geometry as the real thing, so the first paint has the final height. */
export function SkeletonBlock({ kind, width: outer }: { kind: 'FEATURE_START' | 'FEATURE_END' | 'TRIPLE'; width: number }) {
  const width = outer - GRID_PAD * 2
  const cell = cellSize(width, GRID_GAP)
  if (kind === 'TRIPLE') {
    return (
      <View style={styles.block}>
        <View style={[styles.row, { width, gap: GRID_GAP, height: cell }]}>
          {[0, 1, 2].map(i => <Skeleton key={i} width={cell} height={cell} radius={TILE_RADIUS} />)}
        </View>
      </View>
    )
  }
  const bigSize = cell * 2 + GRID_GAP
  return (
    <View style={styles.block}>
      <View style={[kind === 'FEATURE_END' ? styles.rowReverse : styles.row, { width, gap: GRID_GAP, height: bigSize }]}>
        <Skeleton width={bigSize} height={bigSize} radius={TILE_RADIUS} />
        <View style={{ gap: GRID_GAP, width: cell }}>
          <Skeleton width={cell} height={cell} radius={TILE_RADIUS} />
          <Skeleton width={cell} height={cell} radius={TILE_RADIUS} />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: GRID_PAD, paddingBottom: GRID_GAP },
  row: { flexDirection: 'row' },
  rowReverse: { flexDirection: 'row-reverse' },
  scrim: { position: 'absolute', start: 0, end: 0, bottom: 0, height: 44 },
  glyphPlate: {
    position: 'absolute', top: 8, end: 8, width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  metaRow: {
    position: 'absolute', start: 8, end: 8, bottom: 7,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  handleRow: { position: 'absolute', start: 10, end: 10, bottom: 26 },
})
