/* =========================================================
   ReelsUnit — the Reels carousel inside the home feed.

   A short run of 3–5 Reels, about one in ten stories. It is the
   feed's own invitation to the Reels tab: the same ranked, privacy-
   checked Reels the tab would serve, shown as tall tiles. Tapping a
   tile opens the immersive pager on THAT reel with its neighbours.

   When a friend liked or commented on a Reel the tile carries the
   same one-line strip as the post cards ("Sara and 2 others you
   follow liked this") — never anything about friends WATCHING.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { withAlpha } from '@/shared/theme/colors'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { FEED_GUTTER } from '@/features/feeds/components/plate'
import { useHeadline } from '@/features/feeds/services/feedText'

const TILE_W = 148
const TILE_H = 236

export function ReelsUnit({
  reels, onOpen, onSeeAll,
}: {
  reels: any[]
  onOpen: (reel: any, all: any[]) => void
  onSeeAll?: () => void
}) {
  const t = useTheme()
  const c = t.colors
  const headline = useHeadline()
  if (!reels?.length) return null

  return (
    <View>
      <View style={styles.head}>
        <Icon name="reels" size={18} color={c.textSecondary} />
        <Text variant="headline" style={styles.title}>Reels</Text>
        {onSeeAll ? (
          <Touchable onPress={onSeeAll} feedback="dim" noAutoHitSlop style={styles.all}>
            <Text variant="footnote" weight="600" tone="secondary">See all</Text>
          </Touchable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {reels.map(r => {
          const strip = r?._reel?.social?.headline ? headline(r._reel.social.headline) : ''
          const poster = r.media?.[0]?.poster || r.media?.[0]?.url || null
          return (
            <Touchable
              key={r.id}
              onPress={() => onOpen(r, reels)}
              feedback="dim"
              noAutoHitSlop
              accessibilityRole="button"
              accessibilityLabel={`Reel by ${r._author?.full || 'a member'}`}
              style={[styles.tile, { backgroundColor: c.surfaceSunken, borderColor: c.separator }]}
            >
              {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
              <View style={[styles.scrim, { backgroundColor: withAlpha('#000000', 0.38) }]} />
              <View style={styles.play}><Icon name="play" size={22} color={c.overlayText} filled /></View>
              <View style={styles.foot}>
                {strip ? <Text variant="caption" caps={false} color={c.overlayText} numberOfLines={2}>{strip}</Text> : null}
                <Text variant="footnote" weight="600" color={c.overlayText} numberOfLines={1}>{r._author?.full || ''}</Text>
              </View>
            </Touchable>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: FEED_GUTTER, paddingTop: space.md, paddingBottom: space.sm },
  title: { flex: 1 },
  all: { minHeight: 36, justifyContent: 'center' },
  strip: { paddingHorizontal: FEED_GUTTER, gap: space.sm2, paddingBottom: space.md },
  tile: { width: TILE_W, height: TILE_H, borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  scrim: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 },
  play: { position: 'absolute', top: 10, end: 10 },
  foot: { position: 'absolute', start: 0, end: 0, bottom: 0, padding: space.sm2, gap: 2 },
})
