/* =========================================================
   MetricStrip — the six numbers a paper carries.

   Shares are the seventh counter and are deliberately NOT a cell
   here: the strip measures how the work was received (read,
   downloaded, cited, discussed), and a share tally belongs with
   the act of sharing. metrics.shares does exist — the adapter
   fills it and SHARE_COUNT_UPDATED keeps it live — and the share
   sheet is what prints it.
   ========================================================= */
import React from 'react'
import { I18nManager, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { withAlpha } from '@/shared/theme/colors'
import { Icon, NumericText, Text, Touchable, formatCount, type IconName } from '@/shared/ui'
import type { Metrics } from '@/features/research/components/types'

type Cell = { key: keyof Metrics; icon: IconName; label: string }

/* Fixed order — a metric that moves between two screens reads as a different
   metric. */
const CELLS: Cell[] = [
  { key: 'views', icon: 'eye', label: 'Views' },
  { key: 'reactions', icon: 'heart', label: 'Likes' },
  { key: 'comments', icon: 'comment', label: 'Comments' },
  { key: 'saves', icon: 'bookmark', label: 'Saves' },
  { key: 'downloads', icon: 'download', label: 'Downloads' },
  { key: 'citations', icon: 'cite', label: 'Citations' },
]

function MetricStripBase({
  metrics, compact = false, onPressComments, onPressCitations, onPressReactions, style,
}: {
  metrics: Metrics
  compact?: boolean
  onPressComments?: () => void
  onPressCitations?: () => void
  onPressReactions?: () => void
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const c = t.colors

  const press: Partial<Record<keyof Metrics, (() => void) | undefined>> = {
    comments: onPressComments,
    citations: onPressCitations,
    reactions: onPressReactions,
  }

  if (compact) {
    return (
      <View style={[styles.row, { gap: space.md2 }, style]}>
        {CELLS.map(cell => (
          <View key={cell.key} style={styles.pair}>
            <Icon name={cell.icon} size={13} color={c.textFaint} />
            <NumericText variant="caption" tone="muted">{formatCount(metrics?.[cell.key])}</NumericText>
          </View>
        ))}
      </View>
    )
  }

  return <MetricTiles metrics={metrics} press={press} style={style} />
}

/* The paper page's strip (owner, 2026-12-27): one roomy tile per number, the label on ONE line ("Downloads" never
   breaks), and when the six tiles are wider than the screen the row scrolls sideways. A soft fade at the trailing
   edge says there is more until the end is reached. When everything fits, the tiles share the width evenly. */
function MetricTiles({
  metrics, press, style,
}: {
  metrics: Metrics
  press: Partial<Record<keyof Metrics, (() => void) | undefined>>
  style?: StyleProp<ViewStyle>
}) {
  const t = useTheme()
  const c = t.colors
  const [boxW, setBoxW] = React.useState(0)
  const [contentW, setContentW] = React.useState(0)
  const [atEnd, setAtEnd] = React.useState(false)
  const overflows = boxW > 0 && contentW > boxW + 1

  const onScroll = React.useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    setAtEnd(Math.abs(contentOffset.x) + layoutMeasurement.width >= contentSize.width - 4)
  }, [])

  const fadeFrom = withAlpha(c.bg, 0)
  const rtl = I18nManager.isRTL

  return (
    <View style={style} onLayout={e => setBoxW(e.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.track}
        onContentSizeChange={w => setContentW(w)}
        onScroll={onScroll}
        scrollEventThrottle={32}
        scrollEnabled={overflows}
      >
        {CELLS.map(cell => {
          const onPress = press[cell.key]
          const value = formatCount(metrics?.[cell.key])
          const tile = (
            <View style={[styles.tile, { backgroundColor: c.surfaceSunken, borderRadius: radius.md }]}>
              <View style={styles.valueRow}>
                <Icon name={cell.icon} size={14} color={c.accentText} />
                <NumericText variant="title3">{value}</NumericText>
              </View>
              {/* No .toUpperCase() here: `micro` uppercases LATIN ONLY inside the Text primitive, which is what
                  leaves an Arabic or Kurdish label alone. A call-site transform would hit every script. */}
              <Text variant="micro" tone="muted" align="center" numberOfLines={1} style={styles.label}>
                {cell.label}
              </Text>
            </View>
          )
          if (!onPress) {
            return (
              <View key={cell.key} style={styles.slot} accessible accessibilityLabel={`${value} ${cell.label}`}>
                {tile}
              </View>
            )
          }
          return (
            <Touchable
              key={cell.key}
              onPress={onPress}
              feedback="dim"
              noAutoHitSlop
              style={styles.slot}
              accessibilityRole="button"
              accessibilityLabel={`${value} ${cell.label}`}
            >
              {tile}
            </Touchable>
          )
        })}
      </ScrollView>
      {overflows && !atEnd ? (
        <LinearGradient
          pointerEvents="none"
          colors={[fadeFrom, c.bg]}
          start={{ x: rtl ? 1 : 0, y: 0 }}
          end={{ x: rtl ? 0 : 1, y: 0 }}
          style={styles.fade}
        />
      ) : null}
    </View>
  )
}

/* Memoized: one strip rides every research card in a list, and its props are
   the row's own metrics object plus scalars. */
export const MetricStrip = React.memo(MetricStripBase)

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  track: { flexGrow: 1, gap: space.sm, paddingHorizontal: space.lg },
  slot: { flexGrow: 1, minWidth: 92 },
  tile: { alignItems: 'center', justifyContent: 'center', gap: space.xxs, paddingVertical: space.sm2, paddingHorizontal: space.md },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  label: { marginTop: space.xxs, letterSpacing: 0.6 },
  fade: { position: 'absolute', top: 0, bottom: 0, end: 0, width: 32 },
})
