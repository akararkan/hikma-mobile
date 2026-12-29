/* =========================================================
   The FIRED HEART — the second of Nibras's two reactions
   (2026-12-26, owner: "the heart and fired heart … in posts and
   reels"). A tap gives the heart; HOLDING the heart charges it and
   it catches fire.

   Brand: the fire is drawn in the heart's own reds (deep crimson to
   rose). No yellow, amber or gold anywhere, as the palette demands.
   The server stores it as the existing LOVE reaction type.

   Three exports:
     FireHeartGlyph  the static mark (feed ledger bubbles, the bar)
     ReactionGlyph   the bar's heart: outline / heart / fired heart,
                     with the hold "charge" and the ignite burst
     useHoldCharge   the press-in / press-out pair that drives the
                     charge, for any Touchable that owns the press
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { Icon } from '@/shared/ui'

/** The reaction type the fired heart is stored as. */
export const FIRE_REACTION = 'LOVE'
export const isFired = (reaction?: string | null) => reaction === FIRE_REACTION

/** How long the heart must be held before it catches fire. */
export const HOLD_TO_FIRE_MS = 420

/* The fire's ramp: root, body, tip. Reds only. */
const FIRE_ROOT = '#7E2420'
const FIRE_BODY = '#B3453E'
const FIRE_TIP = '#EE9086'

const HEART = 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
const FLAME_MID = 'M12 0.6C13.9 3.7 16.7 5.9 16.7 10.1 16.7 13 14.6 14.8 12 14.8 9.4 14.8 7.3 13 7.3 10.1 7.3 7.8 8.8 6.5 9.7 4.8 10.1 6.5 10.9 7.3 11.5 7.6 11.3 5.3 11.5 2.9 12 0.6Z'
const FLAME_L = 'M6.4 4.6C7.6 6.8 9.1 8.1 9.1 10.6 9.1 12.4 7.8 13.7 6.2 13.7 4.6 13.7 3.5 12.4 3.5 10.7 3.5 8.5 5.4 7.2 6.4 4.6Z'
const FLAME_R = 'M17.6 4.6C16.4 6.8 14.9 8.1 14.9 10.6 14.9 12.4 16.2 13.7 17.8 13.7 19.4 13.7 20.5 12.4 20.5 10.7 20.5 8.5 18.6 7.2 17.6 4.6Z'
/* One small tongue of flame for the burst particles (drawn in a 10×14 box). */
const SPARK = 'M5 0C6.4 2.6 9 4.4 9 8 9 11 7.2 13.6 5 13.6 2.8 13.6 1 11 1 8 1 5.6 2.6 4.4 3.4 2.6 3.8 4 4.4 4.8 4.8 5 4.7 3.4 4.8 1.6 5 0Z'

/** The static fired heart: three tongues of red flame rising behind a heart. */
export function FireHeartGlyph({ size, flicker }: { size: number; flicker?: SharedValue<number> }) {
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, '')
  const flames = useAnimatedStyle(() => {
    const f = flicker ? flicker.value : 0
    return { transform: [{ translateY: size * 0.3 }, { scaleY: 1 + f * 0.1 }, { scaleX: 1 - f * 0.04 }, { translateY: -size * 0.3 }] }
  })
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, flames]}>
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Defs>
            <LinearGradient id={`f${id}`} x1="0" y1="1" x2="0" y2="0">
              <Stop offset="0" stopColor={FIRE_ROOT} />
              <Stop offset="0.55" stopColor={FIRE_BODY} />
              <Stop offset="1" stopColor={FIRE_TIP} />
            </LinearGradient>
          </Defs>
          <Path d={FLAME_L} fill={`url(#f${id})`} opacity={0.9} />
          <Path d={FLAME_R} fill={`url(#f${id})`} opacity={0.9} />
          <Path d={FLAME_MID} fill={`url(#f${id})`} />
        </Svg>
      </Animated.View>
      <Svg width={size} height={size} viewBox="0 0 24 24" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`h${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#C9534B" />
            <Stop offset="1" stopColor="#9C3530" />
          </LinearGradient>
        </Defs>
        <G transform="translate(2.16 6.4) scale(0.82)">
          <Path d={HEART} fill={`url(#h${id})`} />
          <Ellipse cx="7.4" cy="7.6" rx="2.6" ry="1.7" fill="#FFFFFF" opacity={0.28} transform="rotate(-28 7.4 7.6)" />
        </G>
      </Svg>
    </View>
  )
}

/** One burst particle: a small flame that leaps up, drifts and fades. */
function Spark({ size, dx, delay, run }: { size: number; dx: number; delay: number; run: number }) {
  const p = useSharedValue(0)
  React.useEffect(() => {
    if (!run) return
    p.set(0)
    p.set(withDelay(delay, withTiming(1, { duration: 720, easing: Easing.out(Easing.cubic) })))
  }, [run, delay, p])
  const style = useAnimatedStyle(() => {
    const v = p.value
    return {
      opacity: v === 0 ? 0 : v < 0.2 ? v * 5 : 1 - (v - 0.2) / 0.8,
      transform: [
        { translateX: dx * v * size * 0.05 },
        { translateY: -size * 0.1 - v * size * 1.5 },
        { scale: v < 0.3 ? 0.5 + v * 1.7 : 1.01 - (v - 0.3) * 0.9 },
      ],
    }
  })
  const w = size * 0.42
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
      <Animated.View style={[{ width: w, height: w * 1.4 }, style]}>
        <Svg width={w} height={w * 1.4} viewBox="0 0 10 14">
          <Path d={SPARK} fill={dx % 2 ? FIRE_TIP : FIRE_BODY} />
        </Svg>
      </Animated.View>
    </View>
  )
}

const SPARKS = [
  { dx: -11, delay: 0 }, { dx: 9, delay: 40 }, { dx: -4, delay: 90 },
  { dx: 13, delay: 130 }, { dx: 3, delay: 170 }, { dx: -14, delay: 210 },
]

/** The press-in / press-out pair that charges the heart while it is held. */
export function useHoldCharge(enabled: boolean) {
  const t = useTheme()
  const charge = useSharedValue(0)
  const onPressIn = React.useCallback(() => {
    if (!enabled || t.prefs.reducedMotion) return
    charge.set(withTiming(1, { duration: HOLD_TO_FIRE_MS, easing: Easing.in(Easing.quad) }))
  }, [enabled, t.prefs.reducedMotion, charge])
  const onPressOut = React.useCallback(() => {
    cancelAnimation(charge)
    charge.set(withSpring(0, t.motion.spring))
  }, [charge, t.motion.spring])
  return { charge, onPressIn, onPressOut }
}

/**
 * The bar's heart. Outline when not liked, the red heart when liked, the fired heart when the reaction is the fire.
 * `charge` (0..1, from useHoldCharge) swells and shivers the heart while it is held. Turning INTO the fired heart —
 * from a hold, or from any other path — plays the ignite: the heart pops, a ring of warmth spreads, flames leap off.
 */
export function ReactionGlyph({
  liked, reaction, size, idleColor, likeColor, charge,
}: {
  liked: boolean
  reaction?: string | null
  size: number
  idleColor: string
  likeColor: string
  charge?: SharedValue<number>
}) {
  const t = useTheme()
  const fired = liked && isFired(reaction)
  const pop = useSharedValue(1)
  const ring = useSharedValue(0)
  const flicker = useSharedValue(0)
  const [burst, setBurst] = React.useState(0)

  /* Celebrate only the turning-ON edges: like → pop; fire → ignite. A recycled row handed a liked post does not. */
  const prev = React.useRef({ liked, fired })
  React.useEffect(() => {
    const was = prev.current
    prev.current = { liked, fired }
    if (t.prefs.reducedMotion) return
    if (fired && !was.fired) {
      pop.set(withSequence(
        withTiming(0.55, { duration: t.ms(110) }),
        withSpring(1.45, { damping: 7, stiffness: 260 }),
        withSpring(1, t.motion.spring),
      ))
      ring.set(0)
      ring.set(withTiming(1, { duration: t.ms(620), easing: Easing.out(Easing.quad) }))
      flicker.set(withSequence(
        withRepeat(withSequence(withTiming(1, { duration: 120 }), withTiming(0, { duration: 140 })), 4, false),
        withTiming(0, { duration: 100 }),
      ))
      setBurst(b => b + 1)
    } else if (liked && !was.liked) {
      pop.set(withSequence(
        withTiming(0.8, { duration: t.ms(90) }),
        withSpring(1.25, t.motion.spring),
        withSpring(1, t.motion.spring),
      ))
    }
  }, [liked, fired, t, pop, ring, flicker])

  const glyph = useAnimatedStyle(() => {
    const c = charge ? charge.value : 0
    /* Held: swell to 1.22 and shiver faster as the charge nears full. */
    const shiver = c > 0.05 ? Math.sin(c * 38) * 7 * c : 0
    return { transform: [{ scale: pop.value * (1 + c * 0.22) }, { rotate: `${shiver}deg` }] }
  })
  const glow = useAnimatedStyle(() => {
    const c = charge ? charge.value : 0
    const r = ring.value
    const ignite = r > 0 && r < 1
    return {
      opacity: ignite ? 0.45 * (1 - r) : c * 0.28,
      transform: [{ scale: ignite ? 0.6 + r * 1.6 : 0.5 + c * 0.7 }],
    }
  })

  const ringSize = size * 1.9
  return (
    <View style={{ width: size, height: size }}>
      {/* Centred by flex, not by offsets: a child larger than its box overflows it equally on every side. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
        <Animated.View style={[{ width: ringSize, height: ringSize, borderRadius: ringSize / 2, backgroundColor: FIRE_BODY }, glow]} />
      </View>
      <Animated.View style={glyph}>
        {fired
          ? <FireHeartGlyph size={size} flicker={flicker} />
          : <Icon name="heart" size={size} filled={liked} color={liked ? likeColor : idleColor} />}
      </Animated.View>
      {burst ? SPARKS.map((s, i) => <Spark key={`${burst}-${i}`} size={size} dx={s.dx} delay={s.delay} run={burst} />) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
})
