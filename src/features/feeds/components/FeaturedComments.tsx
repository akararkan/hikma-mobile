/* =========================================================
   FeaturedComments — a friend's comment, right under the post.

   One comment by default, two when two different friends commented.
   Each shows the commenter, up to three lines of what they wrote, and a
   caption ("Sara commented") on the one that is the reason the post is
   here, so the header and the comment read as one thought.

   Direction is decided PER COMMENT: a Kurmanji comment under a Sorani
   post is left-to-right inside a right-to-left layout.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Text, Touchable } from '@/shared/ui'
import { FEED_GUTTER } from '@/features/feeds/components/plate'

export interface FeaturedCommentView {
  id: string
  author: { id: string; name: string; avatar: string | null }
  text: string
  time: string
  social: boolean
  dir: 'rtl' | 'ltr' | string
  likes: number
  replies: number
}

export function FeaturedComments({
  comments, total, onPressAll, onPressAuthor,
}: {
  comments: FeaturedCommentView[]
  /** The post's full comment count, for "View all 12 comments". */
  total: number
  onPressAll?: () => void
  onPressAuthor?: (id: string) => void
}) {
  const t = useTheme()
  const c = t.colors
  if (!comments?.length) return null

  return (
    <View style={styles.wrap}>
      {comments.map(cm => (
        <View key={cm.id} style={styles.row}>
          <Avatar
            uri={cm.author.avatar}
            name={cm.author.name}
            seed={cm.author.id}
            size={32}
            onPress={onPressAuthor ? () => onPressAuthor(cm.author.id) : undefined}
          />
          <View style={[styles.bubble, { backgroundColor: c.surfaceSunken }]}>
            <Text variant="footnote" weight="600" numberOfLines={1}>{cm.author.name}</Text>
            <Text
              variant="subhead"
              numberOfLines={3}
              style={{ writingDirection: cm.dir === 'rtl' ? 'rtl' : 'ltr', textAlign: 'auto' }}
            >
              {cm.text}
            </Text>
            <Text variant="caption" caps={false} tone="muted" style={styles.meta}>
              {cm.social ? `${firstName(cm.author.name)} commented · ` : ''}{cm.time}
            </Text>
          </View>
        </View>
      ))}
      {total > comments.length ? (
        <Touchable onPress={onPressAll} feedback="dim" noAutoHitSlop style={styles.all}>
          <Text variant="footnote" weight="600" tone="secondary">
            {`View all ${total} comments`}
          </Text>
        </Touchable>
      ) : null}
    </View>
  )
}

const firstName = (n: string) => n.split(' ')[0] || n

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: FEED_GUTTER, paddingTop: space.sm2, paddingBottom: space.sm, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm2 },
  bubble: { flex: 1, borderRadius: 14, paddingHorizontal: space.sm2, paddingVertical: space.xs2 },
  meta: { marginTop: 2 },
  all: { minHeight: 36, justifyContent: 'center' },
})
