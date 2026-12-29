/* =========================================================
   The action rail — on the END side (right in LTR, left in RTL:
   the card anchors it with `end`, which Yoga mirrors).

   Reels Viewer §5.1: Like · Comment · Save · Share · More, and
   nothing else. The avatar and the Follow pill moved to the
   creator line (owner decision 1, the recommended layout) —
   a short rail crowds the video less and reads right in RTL.

   · Counts use reelCount: TRUNCATED, never rounded up (1,999 →
     "1.9K"), and 0 shows the icon alone. A creator who hides
     like counts gets the button without a number.
   · State is never colour alone: liked / saved are FILLED
     glyphs, unliked / unsaved are outlines.
   · Every button's label carries its count for a screen reader
     ("Like, 12,400 likes").
   · Comments off is not "disabled-and-silent": the button stays
     tappable and says why (§11 #15).

   PLACEMENT IS THE PARENT'S. This root is an ordinary in-flow
   column with a real height — never re-introduce
   `position:'absolute'` here (a child drawn outside its
   parent's box is untappable on Android).

   `disabled` is not cosmetic — a reel held for review has its
   engagement affordances switched off, because the post is not
   visible to anyone else yet and a like it cannot receive is a
   lie.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { Icon, NumericText, Touchable } from '@/shared/ui'
import { SQUARE_STYLE, useSquareCorners, useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { STAGE, TEXT_SHADOW_STRONG } from '@/features/reels/components/skin'
import { exactCount, reelCount, viewerLang } from '@/features/reels/lib/viewerText'
import { fillText, reelText } from '@/features/reels/lib/viewerStrings'
import { RAIL_GAP, RAIL_PLATE, RAIL_PLATE_ALPHA } from '@/features/reels/lib/reelChrome'
import { HOLD_TO_FIRE_MS, ReactionGlyph, isFired, useHoldCharge } from '@/features/posts/components/FireHeart'

const LIKED = STAGE.like

export interface ReelActionRailProps {
  likes: number
  comments: number
  shares: number
  saves: number
  liked: boolean
  /** The viewer's reaction while liked: LOVE shows the fired heart. */
  reaction?: string | null
  saved: boolean
  /** Creator chose to hide the like count (`countsVisible.likes === false`). */
  hideLikeCount?: boolean
  /** `permissions.comments === false` — the button explains instead of opening. */
  commentsOff?: boolean
  disabled?: boolean
  onLike: () => void
  /** Holding the heart gives the fired heart. */
  onFire?: () => void
  onComment: () => void
  onCommentsOff?: () => void
  onShare: () => void
  onSave: () => void
  /** Long-press on Save: choose a collection (P2). */
  onSaveLongPress?: () => void
  onMore: () => void
}

function RailButton({
  icon, glyph, filled, color, size, count, label, hint, disabled, dimmed, onPress, onLongPress, onPressIn, onPressOut,
}: {
  icon: any
  /** A custom mark in place of the icon (the reaction heart); it carries its own pops. */
  glyph?: React.ReactNode
  hint?: string
  onPressIn?: () => void
  onPressOut?: () => void
  filled?: boolean
  color?: string
  size: number
  count?: string
  label: string
  disabled?: boolean
  dimmed?: boolean
  onPress: () => void
  onLongPress?: () => void
}) {
  const t = useTheme()
  const square = useSquareCorners()   // guest mode draws every plate square (owner, 2026-12-29)
  const pop = useSharedValue(0)
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: 1 + pop.value }] }))

  const press = () => {
    /* Pop to ~1.22 and settle on the house spring; reduced motion cuts and
       lets the fill/count change carry the confirm. */
    if (!t.prefs.reducedMotion && !dimmed && !glyph) {
      pop.set(withSequence(withTiming(0.22, { duration: t.ms(90) }), withSpring(0, t.motion.spring)))
    }
    onPress()
  }

  return (
    <Touchable
      onPress={press}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      delayLongPress={onLongPress && glyph ? HOLD_TO_FIRE_MS : undefined}
      disabled={disabled}
      feedback="none"
      haptic="light"
      noAutoHitSlop
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled || !!dimmed }}
      style={[styles.item, dimmed ? styles.dimmed : null]}
    >
      {/* A translucent dark disc behind EVERY glyph, so the icon reads on a white
          sky as well as on a night scene (contrast ≥ 3:1 even over pure white —
          see reelChrome.RAIL_PLATE_ALPHA). The scale pop is on the disc too. */}
      <Animated.View style={[styles.plate, square ? SQUARE_STYLE : null, anim]}>
        {glyph ?? <Icon name={icon} size={size} color={color ?? '#FFFFFF'} filled={filled} style={styles.glyph} />}
      </Animated.View>
      {count ? <RailCount text={count} /> : null}
    </Touchable>
  )
}

/* The counter under the glyph ticks when a press moves it — old figure out
   up, new in from below. Only a change of the SHOWN text animates; a recycled
   cell's wholesale jump (a different reel) also changes it, so the tick is
   limited to the shared-value crossfade, which is cheap either way. */
function RailCount({ text }: { text: string }) {
  const t = useTheme()
  const [shown, setShown] = React.useState({ cur: text, ghost: null as string | null })
  if (shown.cur !== text) setShown({ cur: text, ghost: t.prefs.reducedMotion ? null : shown.cur })
  const tick = useSharedValue(1)

  React.useEffect(() => {
    if (!shown.ghost) return
    tick.set(0)
    tick.set(withTiming(1, { duration: t.ms(t.motion.fast) }))
    const id = setTimeout(() => setShown(s => ({ ...s, ghost: null })), t.motion.fast + 40)
    return () => clearTimeout(id)
  }, [shown.ghost, tick, t])

  const inStyle = useAnimatedStyle(() => ({
    opacity: tick.value,
    transform: [{ translateY: (1 - tick.value) * 6 }],
  }))
  const outStyle = useAnimatedStyle(() => ({
    opacity: 1 - tick.value,
    transform: [{ translateY: tick.value * -6 }],
  }))

  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Animated.View style={inStyle}>
        <NumericText variant="caption" color="rgba(255,255,255,0.94)" align="center" style={styles.count}>
          {shown.cur}
        </NumericText>
      </Animated.View>
      {shown.ghost != null ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, outStyle]}>
          <NumericText variant="caption" color="rgba(255,255,255,0.94)" align="center" style={styles.count}>
            {shown.ghost}
          </NumericText>
        </Animated.View>
      ) : null}
    </View>
  )
}

export function ReelActionRail({
  likes, comments, shares, saves, liked, reaction, saved, hideLikeCount, commentsOff, disabled,
  onLike, onFire, onComment, onCommentsOff, onShare, onSave, onSaveLongPress, onMore,
}: ReelActionRailProps) {
  const hold = useHoldCharge(!!onFire && !disabled)
  const fired = liked && isFired(reaction)
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const n = (v: number) => reelCount(v, lang)
  const say = (verb: string, tpl: string, v: number) =>
    v > 0 ? `${verb}, ${fillText(tpl, { count: exactCount(v, lang) })}` : verb

  return (
    <View style={styles.rail} pointerEvents="box-none">
      <RailButton
        icon="heart"
        glyph={<ReactionGlyph liked={liked} reaction={reaction} size={30} idleColor="#FFFFFF" likeColor={LIKED} charge={hold.charge} />}
        filled={liked}
        color={liked ? LIKED : '#FFFFFF'}
        size={30}
        count={hideLikeCount ? '' : n(likes)}
        label={hideLikeCount ? (liked ? S.unlike : S.like) : say(liked ? S.unlike : S.like, S.likesA11y, likes)}
        hint={onFire && !fired ? 'Hold for a fired heart' : undefined}
        disabled={disabled}
        onPress={onLike}
        onLongPress={onFire}
        onPressIn={hold.onPressIn}
        onPressOut={hold.onPressOut}
      />
      <RailButton
        icon="comment"
        size={29}
        count={commentsOff ? '' : n(comments)}
        label={commentsOff ? S.commentsOff : say(S.comments, S.commentsA11y, comments)}
        disabled={disabled}
        dimmed={commentsOff}
        onPress={commentsOff ? (onCommentsOff ?? (() => {})) : onComment}
      />
      <RailButton
        icon="bookmark"
        filled={saved}
        size={28}
        count={n(saves)}
        label={say(saved ? S.unsave : S.save, S.savesA11y, saves)}
        disabled={disabled}
        onPress={onSave}
        onLongPress={onSaveLongPress}
      />
      <RailButton icon="share" size={28} count={n(shares)} label={say(S.share, S.sharesA11y, shares)} disabled={disabled} onPress={onShare} />
      <RailButton icon="more" size={24} label={S.more} onPress={onMore} />
    </View>
  )
}

const styles = StyleSheet.create({
  /* In flow, so the column has a real height inside the card's wrapper. */
  rail: { width: 64, alignItems: 'center', gap: RAIL_GAP },
  /* 44pt minimum touch target (§10) — the plate itself is 44. */
  item: { alignItems: 'center', gap: space.xs, minWidth: 48, minHeight: RAIL_PLATE, justifyContent: 'center' },
  plate: {
    width: RAIL_PLATE,
    height: RAIL_PLATE,
    borderRadius: RAIL_PLATE / 2,
    backgroundColor: `rgba(0,0,0,${RAIL_PLATE_ALPHA})`,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.45 },
  /* The rail's top half clears the bottom scrim on a tall phone, so the
     legibility here is the strong shadow, not the gradient. */
  glyph: TEXT_SHADOW_STRONG,
  count: TEXT_SHADOW_STRONG,
})
