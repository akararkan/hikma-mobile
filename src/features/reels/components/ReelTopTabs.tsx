/* =========================================================
   The tab switch over the pager (three or four tabs).

   @/ui's SegmentedControl is scheme-aware — it paints a light
   track and near-black labels, which is unreadable over video.
   This is the same control expressed in the stage's fixed
   white ramp, with a sliding rule instead of a filled pill so
   nothing occludes the frame behind it.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Text, Touchable, fireHaptic } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { STAGE, TEXT_SHADOW } from '@/features/reels/components/skin'

const RULE_WIDTH = 18
/* The labels (formerly four: For You · Following · Friends · Latest) have to fit between the
   40pt spacer and the 40pt camera button on a 360pt phone: 360 − 2×12 chrome
   padding − 80 = 256pt. At subhead 13.5pt the labels measure ≈ 190pt (SF Pro,
   one of them bold) to ≈ 196pt (Roboto), so 8pt side padding (64pt) overflowed
   on Android by a few points and at any larger text size. The compact padding
   is 6pt (48pt total → ≈ 244pt), the row may shrink, and the labels scale down
   (never below 80%) instead of running under the camera button at large text
   sizes or on narrower phones. */
const PAD_WIDE = space.md
const PAD_COMPACT = 6

export interface ReelTopTabsProps<T extends string> {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}

export function ReelTopTabs<T extends string>({ options, value, onChange }: ReelTopTabsProps<T>) {
  const t = useTheme()
  const compact = options.length > 3
  const pad = compact ? PAD_COMPACT : PAD_WIDE
  const index = Math.max(0, options.findIndex(o => o.value === value))
  const [widths, setWidths] = React.useState<number[]>(() => options.map(() => 0))
  const slide = useSharedValue(0)

  /* The rule is centred under a segment, so its offset is the sum of every
     segment before it plus half of this one — which needs real measurements,
     because "Following" is a third wider than "Latest". */
  const offset = React.useMemo(() => {
    let x = 0
    for (let i = 0; i < index; i++) x += widths[i] ?? 0
    return x + (widths[index] ?? 0) / 2 - RULE_WIDTH / 2
  }, [index, widths])

  React.useEffect(() => {
    slide.value = withTiming(offset, { duration: t.ms(180) })
  }, [offset, slide, t])

  const rule = useAnimatedStyle(() => ({ transform: [{ translateX: slide.value }] }))

  return (
    <View style={[styles.wrap, compact && styles.wrapShrink]}>
      <View style={[styles.row, compact && styles.rowFill]}>
        {options.map((o, i) => {
          const active = o.value === value
          return (
            <Touchable
              key={o.value}
              onPress={() => { if (!active) { fireHaptic('select'); onChange(o.value) } }}
              feedback="dim"
              noAutoHitSlop
              accessibilityState={{ selected: active }}
              style={[styles.tab, { paddingHorizontal: pad }, compact && styles.tabShrink]}
              onLayout={e => {
                const w = e.nativeEvent.layout.width
                setWidths(prev => (prev[i] === w ? prev : prev.map((v, j) => (j === i ? w : v))))
              }}
            >
              <Text
                variant="subhead"
                weight={active ? '700' : '500'}
                color={active ? STAGE.fg : STAGE.fgMuted}
                align="center"
                numberOfLines={1}
                adjustsFontSizeToFit={compact}
                minimumFontScale={0.8}
                style={TEXT_SHADOW}
              >
                {o.label}
              </Text>
            </Touchable>
          )
        })}
      </View>
      <Animated.View style={[styles.rule, rule]} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'center', alignItems: 'flex-start' },
  /* Compact (four tabs): may give up width between the spacer and the camera button rather than overlap it. */
  wrapShrink: { flexShrink: 1, minWidth: 0 },
  tabShrink: { flexShrink: 1, minWidth: 0 },
  rowFill: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center' },
  tab: { height: 32, justifyContent: 'center' },
  rule: { width: RULE_WIDTH, height: 2, borderRadius: 1, backgroundColor: STAGE.fg, marginTop: space.xxs },
})
