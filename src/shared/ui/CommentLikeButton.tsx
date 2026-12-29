/* =========================================================
   CommentLikeButton — the heart under a comment.

   The owner (2026-12-26): a comment "can not be liked well". The old
   heart was a 14pt glyph with no side padding, so a thumb often
   missed it. This one:
   · a 44pt-wide, 36pt-tall target (plus slop) around an 18pt heart;
   · a light haptic and a short "pop" the moment it turns red (a
     plain fade-free change under reduced motion);
   · the count beside it, red while liked;
   · a real toggle for screen readers (selected state, clear label).
   It draws only; the screen owns the request and its retries.
   ========================================================= */
import React from 'react'
import { StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { Icon } from '@/shared/ui/Icon'
import { NumericText } from '@/shared/ui/Text'
import { Touchable } from '@/shared/ui/Touchable'
import { formatCount } from '@/shared/ui/Chip'

const LABEL = { like: 'Like comment', unlike: 'Unlike comment' }

export function CommentLikeButton({ liked, count, onPress, color, likedColor, disabled }: {
  liked: boolean
  count: number
  onPress: () => void
  /** Ink when not liked (defaults to the faint text colour). */
  color?: string
  /** Ink when liked (defaults to the theme's like red). */
  likedColor?: string
  disabled?: boolean
}) {
  const t = useTheme()
  const c = t.colors
  const scale = useSharedValue(1)
  const was = React.useRef(liked)

  React.useEffect(() => {
    if (liked && !was.current && !t.prefs.reducedMotion) {
      scale.value = withSequence(withTiming(1.35, { duration: 110 }), withSpring(1, { damping: 9, stiffness: 260 }))
    }
    was.current = liked
  }, [liked, scale, t.prefs.reducedMotion])

  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const ink = liked ? (likedColor ?? c.like) : (color ?? c.textFaint)

  return (
    <Touchable
      onPress={onPress}
      disabled={disabled}
      feedback="none"
      haptic="light"
      noAutoHitSlop
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={liked ? LABEL.unlike : LABEL.like}
      accessibilityState={{ selected: liked, disabled: !!disabled }}
      style={styles.target}
    >
      <Animated.View style={pop}>
        <Icon name="heart" size={18} filled={liked} color={ink} />
      </Animated.View>
      {count > 0 ? (
        <NumericText variant="footnote" weight="600" color={ink}>{formatCount(count)}</NumericText>
      ) : null}
    </Touchable>
  )
}

const styles = StyleSheet.create({
  target: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 44, minHeight: 36, paddingHorizontal: 6 },
})
