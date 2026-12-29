/* =========================================================
   SocialContextBar — "Sara and 2 others you follow liked this".

   The line that tells you WHY a post you did not follow is in front
   of you: people you follow reacted to it, commented on it or shared
   it. Up to two overlapping faces (24pt) and one line of text, on a
   soft Oxford-blue wash (8% in light, 16% in dark). Tapping opens the
   list of people who reacted — only people the server says you may see.

   It never shows anything private: the server has already dropped
   every action whose owner does not share it with you, and saves,
   views and searches are never social to begin with.

   `placement` FOOTER (you follow the author) is the same line, quieter
   and without the wash — the post is shown once, not twice.
   ========================================================= */
import React from 'react'
import { StyleSheet } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { withAlpha } from '@/shared/theme/colors'
import { space } from '@/shared/theme/tokens'
import { AvatarStack, Text, Touchable } from '@/shared/ui'
import { FEED_GUTTER } from '@/features/feeds/components/plate'
import { useHeadline } from '@/features/feeds/services/feedText'

export interface SocialContext {
  action: string | null
  placement: 'HEADER' | 'FOOTER'
  actors: { id: string; name: string; avatar: string | null; relationship: string | null }[]
  total: number
  headline: { key: string; params: Record<string, any> } | null
}

export function SocialContextBar({
  social, onPress, placement,
}: {
  social: SocialContext | null | undefined
  onPress?: () => void
  /** Overrides the server's placement — compact cards (research, questions) always use the quiet footer line. */
  placement?: 'HEADER' | 'FOOTER'
}) {
  const t = useTheme()
  const c = t.colors
  const headline = useHeadline()
  if (!social || !social.headline) return null
  const text = headline(social.headline)
  if (!text) return null
  const header = (placement ?? social.placement) !== 'FOOTER'

  return (
    <Touchable
      onPress={onPress}
      feedback="dim"
      noAutoHitSlop
      accessibilityRole="button"
      accessibilityLabel={text}
      style={[
        styles.bar,
        header
          ? { backgroundColor: withAlpha(c.accent, t.scheme === 'dark' ? 0.16 : 0.08) }
          : styles.footer,
      ]}
    >
      <AvatarStack
        size={24}
        max={2}
        users={social.actors.map(a => ({ id: a.id, avatarUrl: a.avatar, name: a.name }))}
      />
      <Text variant="footnote" tone={header ? 'secondary' : 'muted'} numberOfLines={2} style={styles.text}>
        {text}
      </Text>
    </Touchable>
  )
}

const styles = StyleSheet.create({
  /* 44pt tall: a touch target, and the wash is a band, not a pill. */
  bar: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm2,
    paddingHorizontal: FEED_GUTTER,
    paddingVertical: space.xs2,
    marginBottom: space.sm2,
    marginTop: -space.md,   // sits flush against the plate's crown rule
  },
  footer: { marginTop: space.xs2, marginBottom: 0, minHeight: 36 },
  text: { flex: 1 },
})
