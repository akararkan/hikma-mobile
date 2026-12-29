/* =========================================================
   ReorderStrip — a wrapping grid of small tiles you can re-order by
   LONG-PRESS then DRAG (create-flow brief §6.5: "Reorder by long-press and drag,
   with a clear drop indicator").

   · Long-press lifts a tile (haptic, slight scale); dragging moves it; a thin
     accent marker shows where it will land; letting go commits via `onMove`.
   · Tiles wrap into rows, so a drag never has to scroll. Slot 0 is the START of
     the first row — right in RTL — and the maths folds the direction in
     (shared/lib/reorderMath.ts, unit-tested).
   · EVERY gesture has a button alternative: each tile also exposes the screen
     reader's custom actions "Move earlier / Move later", and the screens that
     host the strip keep their Earlier / Later buttons.
   · Reduced motion: no lift scale; the marker still shows.
   · Gestures use gesture-handler's Pan with `activateAfterLongPress`, driving
     reanimated shared values through `.set()` (React Compiler friendly).
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { announce } from '@/shared/theme/announce'
import { Text } from '@/shared/ui/Text'
import { fireHaptic } from '@/shared/ui/Touchable'
import {
  dropMarker, gridColumns, gridHeight, moveAnnouncement, slotFromPoint, slotOrigin,
} from '@/shared/lib/reorderMath'

export interface ReorderTile { id: string; uri?: string | null; label: string; badge?: string | null }

export interface ReorderStripProps {
  tiles: readonly ReorderTile[]
  /** Called once, on drop (or from an accessibility action), with the tile's old and new index. */
  onMove: (from: number, to: number) => void
  tile?: number
  gap?: number
  /** "Photo 3 of 5" style label for a tile; the strip adds the reorder hint. */
  describe: (index: number, count: number, tile: ReorderTile) => string
  /** Spoken after a move: "{{label}} moved to position {{n}} of {{of}}". */
  announceMove: (label: string, position: number, of: number) => string
  actionEarlier: string
  actionLater: string
  hint: string
}

export function ReorderStrip(p: ReorderStripProps) {
  const t = useTheme()
  const tileSize = p.tile ?? 56
  const gap = p.gap ?? 8
  const [width, setWidth] = React.useState(0)
  const cols = gridColumns(width, tileSize, gap)
  const count = p.tiles.length
  const height = gridHeight(count, cols, tileSize, gap)
  const rtl = t.isRTL

  /* Which tile is lifted and where it would land — React state only for the marker; the finger itself moves a
     shared value, so dragging never re-renders the strip. */
  const [lift, setLift] = React.useState<{ from: number; to: number } | null>(null)

  const finish = React.useCallback((from: number, to: number) => {
    setLift(null)
    if (from === to) return
    p.onMove(from, to)
    const a = moveAnnouncement(from, to, count)
    announce(p.announceMove(p.tiles[from]?.label ?? '', a.position, a.of))
  }, [p, count])

  return (
    /* Its own gesture root: inside a native Modal (the layout sheet) the app-level root does not reach the content. */
    <GestureHandlerRootView onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height }} accessibilityRole="list">
      {width > 0 ? p.tiles.map((tile, i) => (
        <Tile
          key={tile.id} tile={tile} index={i} count={count} size={tileSize} gap={gap} cols={cols} width={width} rtl={rtl}
          lifted={lift?.from === i} reduced={t.prefs.reducedMotion}
          describe={p.describe} actionEarlier={p.actionEarlier} actionLater={p.actionLater} hint={p.hint}
          onLift={() => { setLift({ from: i, to: i }); fireHaptic('medium') }}
          onHover={to => setLift(l => (l && l.to !== to ? { from: l.from, to } : l))}
          onDrop={to => finish(i, to)}
          onCancel={() => setLift(null)}
          onStep={dir => { const to = i + dir; if (to >= 0 && to < count) finish(i, to) }}
        />
      )) : null}
      {lift ? <Marker lift={lift} count={count} size={tileSize} gap={gap} cols={cols} width={width} rtl={rtl} /> : null}
    </GestureHandlerRootView>
  )
}

function Marker({ lift, count, size, gap, cols, width, rtl }: { lift: { from: number; to: number }; count: number; size: number; gap: number; cols: number; width: number; rtl: boolean }) {
  const c = useTheme().colors
  if (lift.to === lift.from) return null
  /* Dropping at index `to` puts the tile BEFORE the tile now at `to` when moving up, AFTER it when moving down. */
  const slot = lift.to > lift.from ? lift.to + 1 : lift.to
  const m = dropMarker(slot, cols, size, gap, width, rtl, count)
  return <View pointerEvents="none" style={[styles.marker, { left: m.x, top: m.y, height: m.h, backgroundColor: c.accent }]} />
}

interface TileProps {
  tile: ReorderTile; index: number; count: number; size: number; gap: number; cols: number; width: number; rtl: boolean
  lifted: boolean; reduced: boolean
  describe: ReorderStripProps['describe']; actionEarlier: string; actionLater: string; hint: string
  onLift: () => void; onHover: (to: number) => void; onDrop: (to: number) => void; onCancel: () => void; onStep: (dir: -1 | 1) => void
}

function Tile(p: TileProps) {
  const c = useTheme().colors
  const home = slotOrigin(p.index, p.cols, p.size, p.gap, p.width, p.rtl)
  const dx = useSharedValue(0)
  const dy = useSharedValue(0)
  const scale = useSharedValue(1)

  const gesture = Gesture.Pan()
    .runOnJS(true)
    .activateAfterLongPress(260)
    .onStart(() => { scale.set(withTiming(p.reduced ? 1 : 1.08, { duration: 90 })); p.onLift() })
    .onUpdate(e => {
      dx.set(e.translationX); dy.set(e.translationY)
      p.onHover(slotFromPoint(home.x + p.size / 2 + e.translationX, home.y + p.size / 2 + e.translationY, p.cols, p.size, p.gap, p.width, p.count, p.rtl))
    })
    .onEnd(e => {
      const to = slotFromPoint(home.x + p.size / 2 + e.translationX, home.y + p.size / 2 + e.translationY, p.cols, p.size, p.gap, p.width, p.count, p.rtl)
      dx.set(0); dy.set(0); scale.set(withTiming(1, { duration: 90 }))
      p.onDrop(to)
    })
    .onFinalize((_e, ok) => { if (!ok) { dx.set(0); dy.set(0); scale.set(1); p.onCancel() } })

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: dx.get() }, { translateY: dy.get() }, { scale: scale.get() }],
    zIndex: scale.get() > 1 ? 10 : 0,
    opacity: scale.get() > 1 ? 0.92 : 1,
  }))

  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'earlier') p.onStep(-1)
    else if (e.nativeEvent.actionName === 'later') p.onStep(1)
  }

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.tile, { left: home.x, top: home.y, width: p.size, height: p.size, backgroundColor: c.surfaceSunken, borderColor: p.lifted ? c.accent : c.border }, style]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={p.describe(p.index, p.count, p.tile)}
        accessibilityHint={p.hint}
        accessibilityActions={[
          ...(p.index > 0 ? [{ name: 'earlier', label: p.actionEarlier }] : []),
          ...(p.index < p.count - 1 ? [{ name: 'later', label: p.actionLater }] : []),
        ]}
        onAccessibilityAction={onAction}
      >
        {p.tile.uri ? <Image source={{ uri: p.tile.uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityElementsHidden importantForAccessibility="no" /> : null}
        <View style={[styles.num, { backgroundColor: c.overlayChip }]}>
          <Text variant="micro" color={c.overlayText} caps={false}>{p.tile.badge ?? String(p.index + 1)}</Text>
        </View>
      </Animated.View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', borderRadius: 10, borderWidth: 2, overflow: 'hidden' },
  num: { position: 'absolute', top: 3, start: 3, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  marker: { position: 'absolute', width: 3, borderRadius: 2 },
})
