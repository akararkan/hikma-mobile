/* =========================================================
   PatternCover — a drawn cover for content that has no picture
   (research papers, open questions). 2026-12-25.

   An Oxford-Blue plate with a faint eight-pointed-star lattice
   (the girih star of the brand's geometry) and one soft
   medallion — print-like, never a stock photo. The tone is
   picked from the `seed` (an id), so neighbouring cards differ
   but the same paper always looks the same. Brand palette only:
   blues, white ink, no yellow.

   Children render on top (titles, badges).
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Polygon, Rect, Stop } from 'react-native-svg'

/* [from, to] — every pair is a deep brand blue so white ink stays ≥ 7:1. */
const TONES: readonly [string, string][] = [
  ['#002147', '#0B3A6B'],
  ['#0A2A52', '#1F4E7E'],
  ['#06243F', '#12507A'],
  ['#14254A', '#2C467A'],
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** The tone pair a seed draws with (exported for tests and for matching chrome). */
export function patternTone(seed: string | null | undefined): [string, string] {
  return TONES[hash(String(seed || 'nibras')) % TONES.length] as [string, string]
}

/** An eight-pointed star: two squares, one turned 45°. */
function starPoints(cx: number, cy: number, r: number): [string, string] {
  const sq = (rot: number) => [0, 1, 2, 3].map(k => {
    const a = rot + (Math.PI / 2) * k + Math.PI / 4
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`
  }).join(' ')
  return [sq(0), sq(Math.PI / 4)]
}

const W = 320
const H = 180
const STEP = 40
const STARS: [string, string][] = (() => {
  const out: [string, string][] = []
  for (let y = 0; y <= H + STEP; y += STEP) {
    for (let x = (y / STEP) % 2 ? STEP / 2 : 0; x <= W + STEP; x += STEP) out.push(starPoints(x, y, 13))
  }
  return out
})()

export interface PatternCoverProps {
  seed?: string | null
  style?: StyleProp<ViewStyle>
  children?: React.ReactNode
  /** Lattice strength, 0..1 (default 1). Small tiles look busy at full strength. */
  intensity?: number
}

export const PatternCover = React.memo(function PatternCover({ seed, style, children, intensity = 1 }: PatternCoverProps) {
  const [from, to] = patternTone(seed)
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, '')
  const flip = hash(String(seed || '')) % 2 === 1
  return (
    <View style={[styles.wrap, { backgroundColor: from }, style]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" pointerEvents="none">
        <Defs>
          <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width={W} height={H} fill={`url(#g${id})`} />
        {STARS.map(([a, b], i) => (
          <React.Fragment key={i}>
            <Polygon points={a} fill="none" stroke="#FFFFFF" strokeOpacity={0.07 * intensity} strokeWidth={1} />
            <Polygon points={b} fill="none" stroke="#FFFFFF" strokeOpacity={0.07 * intensity} strokeWidth={1} />
          </React.Fragment>
        ))}
        <Circle cx={flip ? 40 : W - 40} cy={30} r={86} fill="#FFFFFF" fillOpacity={0.05 * intensity} />
        <Circle cx={flip ? 40 : W - 40} cy={30} r={56} fill="none" stroke="#FFFFFF" strokeOpacity={0.12 * intensity} strokeWidth={1} />
      </Svg>
      {children}
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden' },
})
