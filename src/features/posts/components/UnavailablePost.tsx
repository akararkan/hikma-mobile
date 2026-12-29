/* =========================================================
   UnavailablePost — the calm "This post is no longer available." card
   (post-actions BRIEF 4.4, E6/E7). One look for every place a person can
   meet a post that is gone: saved lists, shared posts, notifications, an old
   link. Never an error screen, never a red banner; the only action is the
   optional "Remove from saved" (saved lists), because that row is the
   person's own and will never come back.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, Text } from '@/shared/ui'
import { usePostText } from '../hooks/usePostText'

export interface UnavailablePostProps {
  /** "Remove from saved": shown in saved lists only. */
  onRemove?: () => void
  /** A small tile (grid cell) instead of a full-width card. */
  compact?: boolean
}

export const UnavailablePost = React.memo(function UnavailablePost({ onRemove, compact }: UnavailablePostProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tx } = usePostText()
  return (
    <View
      accessible
      accessibilityLabel={tx('post.unavailable')}
      style={[styles.card, compact ? styles.compact : null, { backgroundColor: c.surfaceSunken }]}
    >
      <Icon name="eyeOff" size={compact ? 20 : 24} color={c.textFaint} />
      <Text variant={compact ? 'footnote' : 'callout'} tone="muted" align="center">{tx('post.unavailable')}</Text>
      {onRemove ? <Button label={tx('post.removeFromSaved')} onPress={onRemove} variant="secondary" size={compact ? 'sm' : 'md'} /> : null}
    </View>
  )
})

const styles = StyleSheet.create({
  /* A feed card is square; the button inside is round-cornered like every button. */
  card: { alignItems: 'center', justifyContent: 'center', gap: space.sm2, paddingVertical: space.xl, paddingHorizontal: space.lg },
  compact: { flex: 1, paddingVertical: space.md, paddingHorizontal: space.sm },
})
