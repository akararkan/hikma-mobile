/* =========================================================
   Explore — the featured carousel at the top of "All" (2026-12-25).

   The first few posts of the trending grid as big rounded cards you
   swipe through, one at a time, with the next card peeking in:

     ┌──────────────────────────────┐┌──
     │ ↗ Trending              ▶    ││
     │                              ││
     │ (photo)                      ││
     │ Caption, two lines …         ││
     │ (av) @handle · 👁 1.2K        ││
     └──────────────────────────────┘└──
                 ━ • • • •

   A tap opens the post (or the reel). The dots follow the swipe.
   The picture paints its ThumbHash / dominant colour first and fades
   in over it, so nothing jumps. Blues and white only, no yellow.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { placeholderOf } from '@/shared/lib/imageVariants'
import { Avatar, Icon, Skeleton, Text, Touchable, formatCount } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { tileLabel, type ExploreTile } from '@/features/search/explore/explorePlan'

/** How many grid posts the carousel takes from the top of the grid. */
export const HERO_COUNT = 5
const SIDE = 16
const GAP = 10
const PEEK = 22

export const ExploreHero = React.memo(function ExploreHero({ tiles, loading, width, onOpen }: {
  tiles: ExploreTile[]
  loading: boolean
  width: number
  onOpen: (tile: ExploreTile) => void
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const cardW = Math.round(width - SIDE * 2 - PEEK)
  const cardH = Math.round(cardW * 0.78)
  const step = cardW + GAP
  const [page, setPage] = React.useState(0)
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = Math.abs(e.nativeEvent.contentOffset.x)
    const next = Math.max(0, Math.min(tiles.length - 1, Math.round(x / step)))
    if (next !== page) setPage(next)
  }
  if (!tiles.length) {
    /* A placeholder card of the final size while the grid loads, so the rows below never move when it fills in. */
    return loading ? (
      <View style={[styles.wrap, { paddingHorizontal: SIDE }]}>
        <Skeleton width={cardW} height={cardH} radius={20} />
        <View style={styles.dots}><View style={[styles.dot, styles.dotOn, { backgroundColor: c.border }]} /></View>
      </View>
    ) : null
  }

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={step}
        snapToAlignment="start"
        disableIntervalMomentum
        onScroll={onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingHorizontal: SIDE, gap: GAP }}
      >
        {tiles.map(tile => (
          <Touchable
            key={tile.key}
            onPress={() => onOpen(tile)}
            feedback="scale"
            noAutoHitSlop
            accessibilityRole="button"
            accessibilityLabel={tileLabel(tile, formatCount)}
            style={[styles.card, { width: cardW, height: cardH, backgroundColor: tile.dominantColor || c.surfaceSunken }, t.shadow(2)]}
          >
            <RemoteImage
              source={tile.imageUrl}
              placeholder={placeholderOf(tile)}
              contentFit="cover"
              transition={t.prefs.reducedMotion ? 0 : 200}
              recyclingKey={tile.key}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(0,16,36,0.28)', 'rgba(0,16,36,0)', 'rgba(0,16,36,0.05)', 'rgba(0,16,36,0.88)']}
              locations={[0, 0.28, 0.5, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.top} pointerEvents="none">
              <View style={styles.badge}>
                <Icon name="trending" size={13} color="#FFFFFF" />
                <Text variant="footnote" weight="700" color="#FFFFFF">{tr('explore.trendingBadge')}</Text>
              </View>
              {tile.isVideo ? (
                <View style={styles.play}>
                  <Icon name="play" size={14} color="#FFFFFF" filled />
                </View>
              ) : null}
            </View>
            <View style={styles.bottom} pointerEvents="none">
              {tile.caption ? (
                <Text variant="headline" weight="700" color="#FFFFFF" numberOfLines={2} align="auto" style={styles.caption}>
                  {tile.caption}
                </Text>
              ) : null}
              <View style={styles.byline}>
                <Avatar name={tile.authorHandle || '?'} seed={tile.authorId || tile.authorHandle} size="xs" />
                {tile.authorHandle ? (
                  <Text variant="footnote" weight="600" color="#FFFFFF" numberOfLines={1} caps={false} style={styles.shrink}>
                    {`⁦@${tile.authorHandle}⁩`}
                  </Text>
                ) : null}
                {tile.views > 0 ? (
                  <View style={styles.views}>
                    <Icon name="eye" size={13} color="rgba(255,255,255,0.85)" />
                    <Text variant="footnote" color="rgba(255,255,255,0.85)" caps={false}>{formatCount(tile.views)}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Touchable>
        ))}
      </ScrollView>
      {tiles.length > 1 ? (
        <View style={styles.dots} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {tiles.map((tile, i) => (
            <View
              key={tile.key}
              style={[styles.dot, i === page ? [styles.dotOn, { backgroundColor: c.accent }] : { backgroundColor: c.border }]}
            />
          ))}
        </View>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: { paddingTop: space.md, paddingBottom: space.xs },
  card: { borderRadius: 20, overflow: 'hidden' },
  top: { position: 'absolute', top: space.md, start: space.md, end: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 28, paddingHorizontal: space.sm2, borderRadius: 14,
    backgroundColor: 'rgba(0,33,71,0.72)',
  },
  play: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  bottom: { position: 'absolute', start: space.md2, end: space.md2, bottom: space.md2, gap: space.sm },
  caption: { lineHeight: 22 },
  byline: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  shrink: { flexShrink: 1 },
  views: { flexDirection: 'row', alignItems: 'center', gap: 4, marginStart: 'auto' },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingTop: space.sm2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 20 },
})
