/* =========================================================
   QuestionCard — a Q&A row in the mixed feed.

   Redesigned 2026-12-25 so a question reads as an invitation to
   answer, not as a post or a paper:
     · a full-width row like every Home row (square corners, a line under it — 2026-12-25);
     · the question's approved cover photo across the top (the
       feed carries it since 2026-12-25), with a "Question" badge
       on it — or, without a cover, a slim drawn band;
     · the question in bold sans (papers use the serif), two
       lines of its body, the asker;
     · the answer and view counts and ONE action: Answer.

   NO PRESS-STATE VISUALS on touch (docs/QNA.md §Card design): no
   seat, no border swap, no dim — the tap simply navigates.
   Brand: blues and white only, no yellow.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, IconButton, Text, Touchable, formatCount } from '@/shared/ui'
import { PatternCover } from '@/shared/ui/PatternCover'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { placeholderOf } from '@/shared/lib/imageVariants'
import { AuthorRow } from '@/features/posts/components/AuthorRow'
import type { QuestionFeedView } from '@/features/feeds/components/types'
import { SocialContextBar } from '@/features/feeds/components/SocialContextBar'
import { FEED_GUTTER, FEED_RULE, feedPlate, plateColors } from '@/features/feeds/components/plate'

export interface QuestionCardProps {
  item: QuestionFeedView
  onPress?: (item: QuestionFeedView) => void
  onAnswer?: (item: QuestionFeedView) => void
  onPressAuthor?: (userId: string) => void
  /** Feed controls for this question (why am I seeing this, not interested, hide, show fewer). */
  onMenu?: (item: QuestionFeedView) => void
}

/* A cover is drawn wide; a very tall one is cropped to this (its centre stays in view). */
const MIN_RATIO = 1.25
const MAX_RATIO = 2

/* Memoized: a feed row must survive unrelated list renders untouched — the
   caller's handlers have to be identity-stable for this to hold. */
export const QuestionCard = React.memo(function QuestionCard({ item, onPress, onAnswer, onPressAuthor, onMenu }: QuestionCardProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, item.coverRatio || 16 / 9))
  const answers = item.answers || 0
  const badge = (
    <View style={[styles.badge, { backgroundColor: c.surface }]}>
      <View style={[styles.qMark, { backgroundColor: c.accent }]}>
        <Text variant="caption" weight="800" color="#FFFFFF" caps={false}>?</Text>
      </View>
      <Text variant="caption" color={c.accentText}>{tr('feedCard.question')}</Text>
    </View>
  )

  return (
    /* Only the cover and the title open the question. The author, Answer and "…" are their own buttons BESIDE that
       target, never inside it: a button inside a button is invalid on the web and hides the inner ones from screen
       readers. */
    <View style={[feedPlate, plateColors(c)]}>
      <Touchable
        onPress={() => onPress?.(item)}
        feedback="dim"
        noAutoHitSlop
        accessibilityRole="button"
        accessibilityLabel={`Question: ${item.title}${item._author?.full ? `, asked by ${item._author.full}` : ''}, ${answers} answers`}
      >
        {item.coverUrl ? (
          <View style={[styles.cover, { aspectRatio: ratio, backgroundColor: item.coverColor || c.surfaceSunken }]}>
            <RemoteImage
              source={item.coverUrl}
              placeholder={placeholderOf({ thumbhash: item.coverThumbhash, blurhash: item.coverBlurhash })}
              contentFit="cover"
              transition={t.prefs.reducedMotion ? 0 : 160}
              recyclingKey={item.coverUrl}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.badgeOnCover}>{badge}</View>
          </View>
        ) : (
          <PatternCover seed={item.id} intensity={0.8} style={styles.band}>
            <View style={styles.badgeOnCover}>{badge}</View>
          </PatternCover>
        )}

        <View style={[styles.body, styles.head]}>
          <Text variant="title3" weight="700" numberOfLines={3} align="auto">{item.title}</Text>
          {item.excerpt ? (
            <Text variant="subhead" tone="secondary" numberOfLines={2} align="auto">{item.excerpt}</Text>
          ) : null}
        </View>
      </Touchable>

      <View style={[styles.body, styles.tail]}>
        <AuthorRow
          author={item._author}
          time={item.time}
          size={28}
          onPress={onPressAuthor ? () => onPressAuthor(item.author) : undefined}
        />

        <View style={[styles.footer, { borderTopColor: c.separator }]}>
          <View style={styles.stats}>
            {item.views ? (
              <View style={styles.stat}>
                <Icon name="eye" size={14} color={c.textMuted} />
                <Text variant="footnote" tone="muted" caps={false}>{formatCount(item.views)}</Text>
              </View>
            ) : null}
          </View>
          <Button
            label={tr('feedCard.answer')}
            icon="edit"
            onPress={() => (onAnswer ? onAnswer(item) : onPress?.(item))}
            variant="primary"
            size="sm"
          />
        </View>
        <SocialContextBar social={item._story?.social} placement="FOOTER" />
      </View>

      {onMenu ? (
        <IconButton
          name="more"
          quiet
          size={20}
          color="#FFFFFF"
          accessibilityLabel="More options for this question"
          onPress={() => onMenu(item)}
          style={[styles.more, { backgroundColor: 'rgba(0,23,47,0.45)' }]}
        />
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  cover: { width: '100%' },
  band: { width: '100%', height: 64 },
  badgeOnCover: { position: 'absolute', start: FEED_GUTTER, bottom: space.md },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs2, height: 26, paddingStart: 3, paddingEnd: space.sm2, borderRadius: 13,
  },
  qMark: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  body: { paddingVertical: space.md2, paddingHorizontal: FEED_GUTTER, gap: space.sm2 },
  head: { paddingBottom: space.sm2 },
  tail: { paddingTop: 0 },
  footer: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingTop: space.sm2,
    borderTopWidth: FEED_RULE, marginTop: space.xs,
  },
  stats: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  more: { position: 'absolute', top: space.sm, end: space.sm, width: 32, height: 32, borderRadius: 16 },
})
