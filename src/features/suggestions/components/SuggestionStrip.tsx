/* =========================================================
   SuggestionStrip — "Suggested for you" in the Home feed
   (docs/suggestions/BRIEF.md §4.1): after the 5th post, up to 8
   cards, "See all" opens the full page.

   · Loading: skeleton cards of the same size, so nothing moves.
   · Failure or nobody to suggest: the strip is not drawn at all.
     It is never worth an error in the middle of someone's feed.
   · It wears the feed's full-bleed plate (white, no radius, the
     grey seam under it), like every other band in the timeline.
   The list itself (Follow, ✕ + Undo, …) lives in the caller's
   useSuggestionList, so several strips share one list.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { FEED_GAP, FEED_GUTTER, plateColors } from '@/features/feeds/components/plate'
import type { SuggestedAccount } from '../lib/suggestion'
import { CARD_W, SuggestionCard, SuggestionCardSkeleton } from './SuggestionCard'

const GAP = 10
export const STRIP_CARDS = 8

const TEXT = {
  title: 'Suggested for you',
  seeAll: 'See all',
  hide: 'Hide suggestions',
}

export interface SuggestionStripProps {
  items: SuggestedAccount[]
  loading?: boolean
  onSeeAll(): void
  onClose?(): void
  onOpenProfile(s: SuggestedAccount): void
  onOpenStory(s: SuggestedAccount): void
  onFollow(s: SuggestedAccount): void
  onDismiss(s: SuggestedAccount): void
  onMore(s: SuggestedAccount): void
}

export function SuggestionStrip({
  items, loading, onSeeAll, onClose, onOpenProfile, onOpenStory, onFollow, onDismiss, onMore,
}: SuggestionStripProps) {
  const t = useTheme()
  const c = t.colors
  if (!loading && !items.length) return null
  const cards = items.slice(0, STRIP_CARDS)

  return (
    <View testID="suggestion-strip" style={[styles.wrap, plateColors(c)]} accessibilityRole="none">
      <View style={styles.head}>
        <Text variant="headline" style={styles.flex} accessibilityRole="header">{TEXT.title}</Text>
        <Touchable onPress={onSeeAll} feedback="dim" noAutoHitSlop style={styles.seeAll} accessibilityRole="link">
          <Text variant="footnote" tone="accent" weight="600">{TEXT.seeAll}</Text>
        </Touchable>
        {onClose ? (
          <Touchable onPress={onClose} feedback="dim" accessibilityLabel={TEXT.hide} hitSlop={10} style={styles.close}>
            <Icon name="close" size={16} color={c.textMuted} />
          </Touchable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={CARD_W + GAP}
        decelerationRate="fast"
        contentContainerStyle={styles.rail}
      >
        {loading && !cards.length
          ? Array.from({ length: 3 }, (_, i) => <SuggestionCardSkeleton key={i} />)
          : cards.map(s => (
            <SuggestionCard key={s.id} s={s} onOpenProfile={onOpenProfile} onOpenStory={onOpenStory}
              onFollow={onFollow} onDismiss={onDismiss} onMore={onMore} />
          ))}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingTop: space.md2, paddingBottom: space.md2, borderBottomWidth: FEED_GAP, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, paddingHorizontal: FEED_GUTTER, paddingBottom: space.md },
  flex: { flex: 1 },
  seeAll: { paddingVertical: space.xxs },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  rail: { paddingHorizontal: FEED_GUTTER, gap: GAP },
})
