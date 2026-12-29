/* =========================================================
   PostActions — the like / comment / share / save bar.

   Four live controls, optimistic and haptic. With
   `labels` (the feed plate) they are four EQUAL
   cells carrying a glyph and its word — a bar that
   can be operated without being learned first, and
   the counts live in the ledger above it. Without
   `labels` they are content-packed chips (the web's
   .pca: 38pt, r-sm corners) that print their own
   counts, with save pushed to the far end. Liked
   wears the rose like-heart, saved fills the Oxford
   navy, in both dresses.

   The heart is a ReactionGlyph (FireHeart.tsx): a tap likes,
   HOLDING it charges the heart and it catches fire — the fired
   heart, Nibras's second reaction. The heart's and bookmark's
   pops are springs on the icon alone: animating the row would
   shift the counters. The
   counter itself ticks — old figure sliding out up, new in
   from below — but only on the ±1 step a press produces, so
   the wholesale jump of a recycled feed row stays a cut.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { HOLD_TO_FIRE_MS, ReactionGlyph, isFired, useHoldCharge } from '@/features/posts/components/FireHeart'
import { Icon, NumericText, Text, Touchable, fireHaptic, formatCount, type HapticKind, type IconName } from '@/shared/ui'

export interface PostActionsProps {
  liked?: boolean
  saved?: boolean
  likes?: number
  comments?: number
  shares?: number
  /** Moderation hold and offline both drop the bar to a readable ghost. */
  disabled?: boolean
  /** The feed plate's bar: equal cells, glyph + word, no counts. */
  labels?: boolean
  /** `overlay` is the fixed white-on-imagery palette — the media viewer. */
  tone?: 'default' | 'overlay'
  /** Detail screens run at 24px icons and a taller bar. */
  size?: 'md' | 'lg'
  /** The viewer's reaction type while `liked` — the fire (LOVE) shows the fired heart. */
  reaction?: string | null
  onLike?: () => void
  /** Holding the heart gives the fired heart. */
  onLikeLongPress?: () => void
  onComment?: () => void
  onShare?: () => void
  onSave?: () => void
  onSaveLongPress?: () => void
  style?: StyleProp<ViewStyle>
}

export function PostActions({
  liked, saved, likes = 0, comments = 0, shares = 0,
  disabled, labels, tone = 'default', size = 'md',
  reaction, onLike, onLikeLongPress, onComment, onShare, onSave, onSaveLongPress, style,
}: PostActionsProps) {
  const t = useTheme()
  const c = t.colors
  const glyph = size === 'lg' ? 24 : 20
  const height = size === 'lg' ? 52 : 44
  /* On imagery the muted text role is unreadable in light mode, so the whole
     bar switches to the fixed overlay palette rather than being tinted. */
  const idle = tone === 'overlay' ? c.overlayText : c.textSecondary
  const heartIdle = tone === 'overlay' ? c.overlayText : c.textMuted
  const on = tone === 'overlay' ? c.overlayText : c.like
  const savedTint = tone === 'overlay' ? c.overlayText : c.accent

  /* The .pca chip, scaled up on the detail screen. */
  const chip: StyleProp<ViewStyle> = [
    styles.chip,
    { height: size === 'lg' ? 44 : 38, paddingHorizontal: size === 'lg' ? 15 : 13, borderRadius: t.radius.sm },
  ]

  /* The heart's pop and ignite ride the LIKED / FIRED TRANSITION inside ReactionGlyph, not the press: a double-tap
     on the media likes without touching the bar, and one trigger covers every path. The hold only CHARGES it. */
  const fired = !!liked && isFired(reaction)
  const hold = useHoldCharge(!!onLikeLongPress && !disabled)
  const heart = (
    <ReactionGlyph liked={!!liked} reaction={reaction} size={glyph} idleColor={tone === 'overlay' ? c.overlayText : heartIdle} likeColor={on} charge={hold.charge} />
  )

  const like = () => {
    if (disabled) return
    fireHaptic('light')
    onLike?.()
  }
  const fire = onLikeLongPress
    ? () => { if (!disabled) { fireHaptic('success'); onLikeLongPress() } }
    : undefined
  const heartLabel = liked ? (fired ? 'Remove fired heart' : 'Unlike') : 'Like'
  const heartHint = onLikeLongPress && !fired ? 'Hold for a fired heart' : undefined

  /* The bookmark confirms the same way the heart does — dip, overshoot,
     settle — one shared value per icon so a like never wobbles the save. */
  const savePop = useSharedValue(1)
  const saveStyle = useAnimatedStyle(() => ({ transform: [{ scale: savePop.value }] }))

  const save = () => {
    if (disabled) return
    if (!t.prefs.reducedMotion) {
      savePop.set(withSequence(
        withTiming(0.8, { duration: t.ms(90) }),
        withSpring(1.25, t.motion.spring),
        withSpring(1, t.motion.spring),
      ))
    }
    onSave?.()
  }

  /* The web's .pc-actions row carries no rule of its own — the stats strip
     above it does. */
  const frame: StyleProp<ViewStyle> = [
    styles.bar,
    { height },
    disabled ? { opacity: 0.4 } : null,
    style,
  ]

  /* THE LABELLED BAR — the feed plate's dress. Four EQUAL cells, each a
     glyph and its word, so the row is operable on sight instead of by
     memory. The counts are deliberately absent: they are printed once, in
     the ledger above, and a figure that appears twice on one card invites
     the reader to check whether the two agree.

     The words stand down above a 1.2 font scale. Four of them wrapped is not
     a bar, and every cell carries the same meaning in its accessibility
     label either way — which is the only reason the words are allowed to
     leave at all. */
  if (labels) {
    const words = t.prefs.fontScale <= 1.2
    return (
      <View style={frame} pointerEvents={disabled ? 'none' : 'auto'}>
        <Cell
          icon="heart"
          glyph={heart}
          word={words ? (liked ? (fired ? 'On fire' : 'Liked') : 'Like') : null}
          color={liked ? on : idle}
          size={glyph}
          onPress={like}
          onLongPress={fire}
          onPressIn={hold.onPressIn}
          onPressOut={hold.onPressOut}
          accessibilityLabel={heartLabel}
          accessibilityHint={heartHint}
          accessibilityState={{ selected: !!liked }}
        />
        <Cell
          icon="comment"
          word={words ? 'Comment' : null}
          color={idle}
          size={glyph}
          onPress={onComment}
          accessibilityLabel="Comments"
        />
        <Cell
          icon="share"
          word={words ? 'Share' : null}
          color={idle}
          size={glyph}
          onPress={onShare}
          accessibilityLabel="Share"
        />
        <Cell
          icon="bookmark"
          filled={!!saved}
          word={words ? (saved ? 'Saved' : 'Save') : null}
          color={saved ? savedTint : idle}
          size={glyph}
          anim={saveStyle}
          haptic="light"
          onPress={onSave ? save : undefined}
          onLongPress={onSaveLongPress}
          accessibilityLabel={saved ? 'Remove from saved' : 'Save'}
          accessibilityState={{ selected: !!saved }}
        />
      </View>
    )
  }

  return (
    <View style={frame} pointerEvents={disabled ? 'none' : 'auto'}>
      <Touchable
        onPress={like}
        onLongPress={fire}
        onPressIn={hold.onPressIn}
        onPressOut={hold.onPressOut}
        delayLongPress={HOLD_TO_FIRE_MS}
        feedback="none"
        noAutoHitSlop
        accessibilityLabel={heartLabel}
        accessibilityHint={heartHint}
        accessibilityState={{ selected: !!liked }}
        style={chip}
      >
        {heart}
        <Count value={likes} color={liked ? on : idle} />
      </Touchable>

      <Action onPress={onComment} accessibilityLabel="Comments" style={chip}>
        <Icon name="comment" size={glyph} color={idle} />
        <Count value={comments} color={idle} />
      </Action>

      <Action onPress={onShare} accessibilityLabel="Share" style={chip}>
        <Icon name="share" size={glyph} color={idle} />
        <Count value={shares} color={idle} />
      </Action>

      <Touchable
        onPress={onSave ? save : undefined}
        onLongPress={onSaveLongPress}
        feedback="scale"
        haptic="light"
        accessibilityLabel={saved ? 'Remove from saved' : 'Save'}
        accessibilityState={{ selected: !!saved }}
        style={[chip, styles.end]}
      >
        <Animated.View style={saveStyle}>
          <Icon name="bookmark" size={glyph} filled={!!saved} color={saved ? savedTint : idle} />
        </Animated.View>
      </Touchable>
    </View>
  )
}

function Action({
  onPress, children, accessibilityLabel, accessibilityState, style,
}: {
  onPress?: () => void
  children: React.ReactNode
  accessibilityLabel: string
  accessibilityState?: { selected?: boolean }
  style?: StyleProp<ViewStyle>
}) {
  return (
    <Touchable
      onPress={onPress}
      feedback="dim"
      noAutoHitSlop
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      style={style}
    >
      {children}
    </Touchable>
  )
}

/* One cell of the labelled bar. `anim` is the owner's spring (the heart and
   the bookmark have one; comment and share do not) — an undefined style on
   an Animated.View is inert, so all four share this body. */
function Cell({
  icon, glyph, word, filled, color, size, anim, haptic = false, onPress, onLongPress, onPressIn, onPressOut,
  accessibilityLabel, accessibilityHint, accessibilityState,
}: {
  icon: IconName
  /** A custom mark in place of the icon (the reaction heart). */
  glyph?: React.ReactNode
  word: string | null
  filled?: boolean
  color: string
  size: number
  anim?: any
  haptic?: HapticKind
  onPress?: () => void
  onLongPress?: () => void
  onPressIn?: () => void
  onPressOut?: () => void
  accessibilityLabel: string
  accessibilityHint?: string
  accessibilityState?: { selected?: boolean }
}) {
  const t = useTheme()
  return (
    <Touchable
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      delayLongPress={onLongPress && glyph ? HOLD_TO_FIRE_MS : undefined}
      feedback={glyph ? 'none' : 'tint'}
      haptic={haptic}
      noAutoHitSlop
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState}
      style={[styles.cell, { borderRadius: t.radius.xs }]}
    >
      {glyph ?? (
        <Animated.View style={anim}>
          <Icon name={icon} size={size} color={color} filled={filled} />
        </Animated.View>
      )}
      {word ? (
        <Text variant="footnote" weight="600" color={color} numberOfLines={1}>{word}</Text>
      ) : null}
    </Touchable>
  )
}

/** Exported for the feed plate's ledger: the same ±1 tick the chip bar and
 *  the reel rail confirm with, so a like on the home feed no longer snaps
 *  its number while every other surface animates. */
export function Count({ value, color, weight = '600' }: { value: number; color: string; weight?: '400' | '500' | '600' }) {
  const t = useTheme()
  /* The tick. A press moves the figure by exactly one, and only that step
     animates — old figure out up, new in from below over `fast`. Anything
     else (a recycled row handed a different post, a server refresh landing
     a bigger delta) is not a confirm and cuts. Tabular figures mean the
     two layers share a width, so nothing beside them jitters. */
  const prev = React.useRef(value)
  const [ghost, setGhost] = React.useState<string | null>(null)
  const tick = useSharedValue(1)

  React.useEffect(() => {
    const before = prev.current
    prev.current = value
    if (value === before) return
    if (t.prefs.reducedMotion || Math.abs(value - before) !== 1 || value === 0) return
    setGhost(before > 0 ? formatCount(before) : null)
    tick.value = 0
    tick.value = withTiming(1, { duration: t.ms(t.motion.fast) })
    const id = setTimeout(() => setGhost(null), t.motion.fast + 40)
    return () => clearTimeout(id)
  }, [value])   // eslint-disable-line react-hooks/exhaustive-deps

  const inStyle = useAnimatedStyle(() => ({
    opacity: tick.value,
    transform: [{ translateY: (1 - tick.value) * 7 }],
  }))
  const outStyle = useAnimatedStyle(() => ({
    opacity: 1 - tick.value,
    transform: [{ translateY: tick.value * -7 }],
  }))

  if (!value) return null
  return (
    <View>
      <Animated.View style={inStyle}>
        {/* The web's .pca label weight — 600 over the footnote size; the
            ledger passes 400 to keep its own voice. */}
        <NumericText variant="footnote" weight={weight} color={color}>{formatCount(value)}</NumericText>
      </Animated.View>
      {ghost != null ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, outStyle]}>
          <NumericText variant="footnote" weight={weight} color={color}>{ghost}</NumericText>
        </Animated.View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  /* A labelled cell takes an equal quarter of the bar and centres its pair;
     `alignSelf: stretch` is what gives the ripple the full 44pt to fill. */
  cell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    alignSelf: 'stretch',
  },
  end: { marginStart: 'auto' },
})
