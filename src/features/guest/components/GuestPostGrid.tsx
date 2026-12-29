/* =========================================================
   A profile's posts as a square-tile grid (3 across, 1 pt gaps,
   square tiles). A picture shows its first image; a video or a
   text post shows a plain tile with its glyph, because the public
   API gives no poster. Opening a tile opens the post or the reel.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { FlatList } from 'react-native-gesture-handler'
import { useRouter, type Href } from 'expo-router'
import { assetUrl } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { Icon, Spinner, Touchable } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { STAGE } from '@/features/reels/components/skin'
import type { GuestPages } from '../hooks/useGuestPages'
import type { GuestPost } from '../types'
import { PagesNotice } from './PagesState'

const COLS = 3
const GAP = 1

export function GuestPostGrid({ pages, empty, header }: {
  pages: GuestPages<GuestPost>
  empty: { title: string; message?: string }
  header: React.ReactElement
}) {
  const t = useTheme()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const size = Math.floor((width - GAP * (COLS - 1)) / COLS)
  const tile = ({ item }: { item: GuestPost }) => {
    /* The tile picture: the first photo, else the cover of the first video (the API's thumbnailUrl). */
    const src = item.media.find(m => m.kind === 'image')?.url ?? item.media.find(m => m.kind === 'video')?.posterUrl ?? null
    const video = item.media.some(m => m.kind === 'video') || item.kind === 'reel'
    return (
      <Touchable
        onPress={() => router.push((item.kind === 'reel' ? `/reels/${item.id}` : `/post/${item.id}`) as Href)}
        accessibilityRole="button"
        accessibilityLabel={item.caption.slice(0, 80) || item.author.displayName}
        style={{ width: size, height: size, backgroundColor: t.colors.surfaceSunken ?? t.colors.surface }}
      >
        {src ? <RemoteImage source={assetUrl(src)} style={StyleSheet.absoluteFill} /> : (
          <View style={styles.glyph}><Icon name={video ? 'play' : 'comment'} size={22} color={t.colors.textMuted} /></View>
        )}
        {src && video ? <View style={styles.badge}><Icon name="play" size={14} color={STAGE.fg} /></View> : null}
      </Touchable>
    )
  }
  return (
    <FlatList
      data={pages.items as GuestPost[]}
      keyExtractor={p => p.id}
      renderItem={tile}
      numColumns={COLS}
      columnWrapperStyle={{ gap: GAP }}
      ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
      ListHeaderComponent={header}
      ListEmptyComponent={<PagesNotice state={pages.state} retryAfterSec={pages.retryAfterSec} onRetry={pages.reload} empty={empty} />}
      ListFooterComponent={pages.more && pages.items.length ? <Spinner /> : null}
      onEndReachedThreshold={0.6}
      onEndReached={pages.loadMore}
    />
  )
}

const styles = StyleSheet.create({
  glyph: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 6, end: 6 },
})
