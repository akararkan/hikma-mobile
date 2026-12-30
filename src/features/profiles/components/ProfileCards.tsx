/* =========================================================
   Profile tab pieces: the reels grid tile, the tab skeleton, and
   the adapters that let Posts, Research and Questions wear the
   Home cards (2026-12-26; the old lighter list cards are gone).

   The tile is React.memo'd and takes an ITEM-FIRST
   `onPress` — `(item) => void`, not `() => void`. That is what
   lets ProfileView hand every row the same three functions
   instead of minting a closure per row: a fresh lambda in the
   prop makes the memo miss on every render, which is the whole
   cost the memo exists to avoid. Every expo-image also carries
   a `recyclingKey`, because FlashList hands a mounted row to the
   next item of its type and without one the previous poster
   keeps painting until the new source resolves.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { assetUrl } from '@/shared/api'
import { Icon, Skeleton, Text, Touchable, formatCount } from '@/shared/ui'

/* researchFrom / postFromFeedItem still hand back the web build's CSS
   shorthand for a cover (`center/cover no-repeat url("…")`), which means
   nothing to an <Image>. Pulling the url back out here beats changing an
   adapter that four other surfaces already read. */
export function bgUrl(css?: string | null): string | null {
  const m = /url\(["']?(.*?)["']?\)/.exec(String(css || ''))
  return m ? assetUrl(m[1]) : null
}

/* ---------------------------------------------------------
   Reel tile — the 3-column grid; a square, like the post tiles (owner, 2026-12-30).
   --------------------------------------------------------- */

export const ReelTile = React.memo(function ReelTile({ reel, onPress, onLongPress }: { reel: any; onPress?: (reel: any) => void; onLongPress?: (reel: any) => void }) {
  const t = useTheme()
  const { width } = useWindowDimensions()
  const size = Math.floor((width - 4) / 3)
  const poster = reel?.media?.[0]?.poster || reel?.media?.[0]?.url || null
  const press = React.useCallback(() => onPress?.(reel), [onPress, reel])
  const hold = React.useCallback(() => onLongPress?.(reel), [onLongPress, reel])

  return (
    <Touchable onPress={press} onLongPress={onLongPress ? hold : undefined} feedback="dim" noAutoHitSlop style={{ padding: space.xxs }}>
      <View style={{ width: size - 2, height: size - 2, backgroundColor: t.colors.surfaceSunken, overflow: 'hidden' }}>
        {poster ? (
          /* Grid tile: recyclingKey so a flick never shows the last reel's
             poster, and no transition — three columns of cross-fade is churn
             the reader never sees finish. */
          <Image
            source={{ uri: assetUrl(poster) }}
            recyclingKey={String(reel?.id ?? poster)}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.center}><Icon name="reels" size={22} color={t.colors.textFaint} /></View>
        )}
        <View style={styles.tileFoot}>
          <Icon name="play" size={12} color={t.colors.overlayText} filled />
          <Text variant="micro" color={t.colors.overlayText}>{formatCount(reel?.views ?? 0)}</Text>
        </View>
      </View>
    </Touchable>
  )
})

/* ---------------------------------------------------------
   Shared bits
   --------------------------------------------------------- */

/* Memoized on two scalars — three or four of these ride every card, and a
   recycled row that only changed its counts should repaint just the counts. */
export function TabSkeleton({ grid }: { grid?: boolean }) {
  const t = useTheme()
  const { width } = useWindowDimensions()

  if (grid) {
    const size = Math.floor((width - 4) / 3)
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {Array.from({ length: 9 }, (_, i) => (
          <View key={i} style={{ padding: space.xxs }}>
            <Skeleton width={size - 2} height={size - 2} radius={0} />
          </View>
        ))}
      </View>
    )
  }

  return (
    <View>
      {Array.from({ length: 4 }, (_, i) => (
        <View key={i} style={{ paddingHorizontal: t.layout.screenPadding, paddingVertical: space.md2, flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1, gap: space.sm }}>
            <Skeleton width="92%" height={12} />
            <Skeleton width="74%" height={12} />
            <Skeleton width="38%" height={10} />
          </View>
          <Skeleton width={76} height={76} radius={t.radius.sm} />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  postRow: { flexDirection: 'row', alignItems: 'flex-start' },
  thumb: { width: 84, height: 84 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm2 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  tileFoot: {
    position: 'absolute', bottom: 5, start: 6,
    flexDirection: 'row', alignItems: 'center', gap: space.xs,
  },
})

/* ---------------------------------------------------------
   Profile tabs wear the HOME cards (owner, 2026-12-26: "the best
   design, not that simple one"). Posts render as full feed posts;
   papers and questions as the Home journal and question cards
   (covers, title on the cover, excerpt, counters). These adapt
   the profile endpoints' shapes to the feed's view types, once
   per row object (WeakMap), so the memoized cards stay still on
   unrelated list renders.
   --------------------------------------------------------- */
const researchViews = new WeakMap<object, any>()
const questionViews = new WeakMap<object, any>()

/** researchFrom → ResearchFeedView (feeds/components/types.ts). */
export function toResearchFeedView(item: any): any {
  if (!item || typeof item !== 'object') return item
  const hit = researchViews.get(item)
  if (hit) return hit
  const coverUrl = bgUrl(item.cover)
  const m = item.metrics || {}
  const view = {
    ...item,
    kind: 'RESEARCH',
    excerpt: item.excerpt ?? item.abstract ?? '',
    coverUrl: item.coverUrl ?? coverUrl,
    hasCover: !!(item.coverUrl ?? coverUrl),
    views: item.views ?? m.views ?? 0,
    comments: item.comments ?? m.comments ?? 0,
    reactions: item.reactions ?? m.reactions ?? 0,
  }
  researchViews.set(item, view)
  return view
}

/** questionFrom → QuestionFeedView. The cover is the question's approved cover object, or none. */
export function toQuestionFeedView(item: any): any {
  if (!item || typeof item !== 'object') return item
  const hit = questionViews.get(item)
  if (hit) return hit
  const cover = item.cover && typeof item.cover === 'object' ? item.cover : null
  const w = Number(cover?.width) || 0, h = Number(cover?.height) || 0
  const view = {
    ...item,
    kind: 'QUESTION',
    excerpt: item.excerpt ?? item.body ?? '',
    coverUrl: item.coverUrl ?? (cover?.url || null),
    coverBlurhash: item.coverBlurhash ?? cover?.blurHash ?? null,
    coverColor: item.coverColor ?? cover?.dominantColor ?? null,
    coverRatio: item.coverRatio ?? (w && h ? w / h : null),
    answers: item.answers ?? 0,
    views: item.views ?? 0,
  }
  questionViews.set(item, view)
  return view
}
