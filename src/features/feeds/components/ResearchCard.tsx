/* =========================================================
   ResearchCard — a research paper in the mixed feed.

   Redesigned 2026-12-25 so a paper reads as a JOURNAL, not as a
   post: a full-width row (square corners, a line under it, like every
   Home row since 2026-12-25) whose top is
   a cover — the paper's cover image under a deep blue scrim, or
   a drawn Oxford-Blue cover (shared/ui/PatternCover) when it has
   none — with the title set ON the cover in the serif voice,
   like a printed issue. Under it: a two-line excerpt of the
   abstract, the author, the real counters (feed v2 carries
   them; zero ones are simply not printed) and a Read action.

   Brand: blues and white only, no yellow.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, IconButton, Text, Touchable, formatCount } from '@/shared/ui'
import { PatternCover } from '@/shared/ui/PatternCover'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { placeholderOf } from '@/shared/lib/imageVariants'
import { AuthorRow } from '@/features/posts/components/AuthorRow'
import { coverUrlOf, type ResearchFeedView } from '@/features/feeds/components/types'
import { SocialContextBar } from '@/features/feeds/components/SocialContextBar'
import { FEED_GUTTER, FEED_RULE, feedPlate, plateColors } from '@/features/feeds/components/plate'

export interface ResearchCardProps {
  item: ResearchFeedView
  onPress?: (item: ResearchFeedView) => void
  onPressAuthor?: (userId: string) => void
  /** Feed controls for this paper (why am I seeing this, not interested, hide, show fewer). */
  onMenu?: (item: ResearchFeedView) => void
}

const INK = '#FFFFFF'
const INK_SOFT = 'rgba(255,255,255,0.82)'

/* Memoized: a feed row must survive unrelated list renders untouched — the
   caller's handlers have to be identity-stable for this to hold. */
export const ResearchCard = React.memo(function ResearchCard({ item, onPress, onPressAuthor, onMenu }: ResearchCardProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const cover = item.coverUrl || (item.hasCover ? coverUrlOf(item.cover) : null)
  const stats = [
    item.views ? { icon: 'eye' as const, n: item.views, label: 'views' } : null,
    item.comments ? { icon: 'comment' as const, n: item.comments, label: 'comments' } : null,
    item.reactions ? { icon: 'heart' as const, n: item.reactions, label: 'reactions' } : null,
  ].filter(Boolean) as { icon: 'eye' | 'comment' | 'heart'; n: number; label: string }[]

  const face = (
    <>
      <View style={styles.coverTop}>
        <View style={styles.badge}>
          <Icon name="research" size={12} color={INK} />
          <Text variant="caption" color={INK}>{tr('feedCard.research')}</Text>
        </View>
      </View>
      <Text
        variant="title3"
        serif
        weight="700"
        color={INK}
        numberOfLines={3}
        align="auto"
        style={styles.coverTitle}
      >
        {item.title}
      </Text>
    </>
  )

  return (
    <View style={[feedPlate, plateColors(c)]}>
      <Touchable
        onPress={() => onPress?.(item)}
        feedback="dim"
        noAutoHitSlop
        accessibilityRole="button"
        accessibilityLabel={`Research: ${item.title}${item._author?.full ? `, by ${item._author.full}` : ''}`}
      >
        {cover ? (
          <View style={[styles.cover, { backgroundColor: item.coverColor || c.scholar }]}>
            <RemoteImage
              source={cover}
              placeholder={placeholderOf({ thumbhash: item.coverThumbhash, blurhash: item.coverBlurhash })}
              contentFit="cover"
              transition={t.prefs.reducedMotion ? 0 : 160}
              recyclingKey={cover}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(0,33,71,0.10)', 'rgba(0,33,71,0.35)', 'rgba(0,23,47,0.92)']}
              locations={[0, 0.45, 1]}
              style={StyleSheet.absoluteFill}
            />
            {face}
          </View>
        ) : (
          <PatternCover seed={item.id} style={styles.cover}>{face}</PatternCover>
        )}

        {item.excerpt ? (
          <View style={[styles.body, styles.head]}>
            <Text variant="subhead" tone="secondary" numberOfLines={2} align="auto">{item.excerpt}</Text>
          </View>
        ) : null}
      </Touchable>

      {/* The author, Read and "…" sit BESIDE the open-paper target, never inside it (no button inside a button). */}
      <View style={[styles.body, item.excerpt ? styles.tail : null]}>
        <AuthorRow
          author={item._author}
          time={item.time}
          size={28}
          onPress={onPressAuthor ? () => onPressAuthor(item.author) : undefined}
        />

        <View style={[styles.footer, { borderTopColor: c.separator }]}>
          <View style={styles.stats}>
            {stats.map(s => (
              <View key={s.label} style={styles.stat} accessibilityLabel={`${formatCount(s.n)} ${s.label}`}>
                <Icon name={s.icon} size={14} color={c.textMuted} />
                <Text variant="footnote" tone="muted" caps={false}>{formatCount(s.n)}</Text>
              </View>
            ))}
          </View>
          <Touchable
            onPress={() => onPress?.(item)}
            feedback="dim"
            accessibilityRole="button"
            accessibilityLabel={`${tr('feedCard.read')}: ${item.title}`}
            style={[styles.read, { backgroundColor: c.accentSoft }]}
          >
            <Icon name="book" size={14} color={c.accentText} />
            <Text variant="footnote" weight="700" color={c.accentText}>{tr('feedCard.read')}</Text>
          </Touchable>
        </View>
        <SocialContextBar social={item._story?.social} placement="FOOTER" />
      </View>

      {onMenu ? (
        <IconButton
          name="more"
          size={20}
          color={INK}
          accessibilityLabel="More options for this paper"
          onPress={() => onMenu(item)}
          style={styles.more}
        />
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  /* Full width: the cover runs edge to edge like a post's photo; the cover and the serif title keep a paper looking
     like a journal, not a post. */
  cover: { width: '100%', aspectRatio: 1.6, justifyContent: 'space-between', paddingVertical: space.md2, paddingHorizontal: FEED_GUTTER },
  coverTop: { flexDirection: 'row', alignItems: 'center' },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 24, paddingHorizontal: space.sm2, borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: StyleSheet.hairlineWidth, borderColor: INK_SOFT,
  },
  coverTitle: { lineHeight: 27 },
  body: { paddingVertical: space.md2, paddingHorizontal: FEED_GUTTER, gap: space.md },
  head: { paddingBottom: 0 },
  tail: { paddingTop: space.md },
  footer: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.sm2,
    borderTopWidth: FEED_RULE,
  },
  stats: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  read: { flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 32, paddingHorizontal: space.md, borderRadius: 16 },
  more: { position: 'absolute', top: space.xs, end: space.xs },
})
