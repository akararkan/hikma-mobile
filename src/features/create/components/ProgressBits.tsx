/* Progress primitives: a linear bar and a ring. Determinate only when the caller KNOWS the percent (spec §5.1). */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { JobTone } from '../lib/jobView.ts'

export function toneColor(c: ReturnType<typeof useTheme>['colors'], tone: JobTone): string {
  switch (tone) {
    case 'success': return c.success
    case 'danger': return c.danger
    case 'muted': return c.textFaint
    default: return c.accent
  }
}

interface BarProps {
  /** 0..100. Ignored when `indeterminate`. */
  pct: number
  indeterminate?: boolean
  tone?: JobTone
  height?: number
  style?: StyleProp<ViewStyle>
}

/** Linear bar. RTL-safe: it fills from the start side and the indeterminate segment travels with the reading direction. */
export function JobBar({ pct, indeterminate, tone = 'accent', height = 4, style }: BarProps) {
  const t = useTheme()
  const c = t.colors
  const [w, setW] = React.useState(0)
  const x = useSharedValue(0)
  const reduced = t.prefs.reducedMotion
  const seg = Math.max(24, w * 0.35)

  React.useEffect(() => {
    if (!indeterminate || reduced || w === 0) { cancelAnimation(x); x.value = 0; return }
    x.value = 0
    x.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, false)
    return () => cancelAnimation(x)
  }, [indeterminate, reduced, w, x])

  const dir = t.isRTL ? -1 : 1
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: dir * (-seg + x.value * (w + seg)) }] }))
  const fill = toneColor(c, tone)

  return (
    <View
      onLayout={e => setW(e.nativeEvent.layout.width)}
      style={[{ height, borderRadius: height / 2, backgroundColor: c.border, overflow: 'hidden', alignItems: 'flex-start' }, style]}
      accessible={false}
    >
      {indeterminate ? (
        reduced
          ? <View style={{ height, width: '40%', borderRadius: height / 2, backgroundColor: fill, opacity: 0.7 }} />
          : <Animated.View style={[{ height, width: seg, borderRadius: height / 2, backgroundColor: fill }, slide]} />
      ) : (
        <View style={{ height, width: `${Math.max(0, Math.min(100, pct))}%`, borderRadius: height / 2, backgroundColor: fill }} />
      )}
    </View>
  )
}

interface RingProps {
  size?: number
  stroke?: number
  /** 0..100, or null for the calm indeterminate arc. */
  pct: number | null
  tone?: JobTone
  children?: React.ReactNode
}

/** Progress ring (profile ghost tile, story ring). */
export function ProgressRing({ size = 44, stroke = 3, pct, tone = 'accent', children }: RingProps) {
  const t = useTheme()
  const c = t.colors
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const spin = useSharedValue(0)
  const reduced = t.prefs.reducedMotion
  const indeterminate = pct == null

  React.useEffect(() => {
    if (!indeterminate || reduced) { cancelAnimation(spin); spin.value = 0; return }
    spin.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.linear }), -1, false)
    return () => cancelAnimation(spin)
  }, [indeterminate, reduced, spin])

  const rot = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }))
  const arc = indeterminate ? circ * 0.28 : circ * (Math.max(0, Math.min(100, pct!)) / 100)
  const color = toneColor(c, tone)

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[StyleSheet.absoluteFill, indeterminate ? rot : null]}>
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.border} strokeWidth={stroke} fill="none" />
          <Circle
            cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
            strokeDasharray={`${arc} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
      </Animated.View>
      {children}
    </View>
  )
}
