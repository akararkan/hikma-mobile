/* =========================================================
   A list of public posts drawn with the app's own PostCard
   (Home, a profile's posts, a tag). Everything on the card that
   needs an account opens the gate; opening a post, a profile or
   a tag is free. No menu, no follow chip, no stories.
   ========================================================= */
import React from 'react'
import { RefreshControl, View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { useRouter, type Href } from 'expo-router'
import { requireAccount } from '@/shared/session/gatePort'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { PostCard } from '@/features/feeds/components/PostCard'
import type { PostView } from '@/features/feeds/components/types'
import { Spinner } from '@/shared/ui'
import type { GuestPages } from '../hooks/useGuestPages'
import { viewPostFrom } from '../lib/adapters'
import { openGuestShare } from '../lib/shareBus'
import type { GuestPost } from '../types'
import { PagesNotice } from './PagesState'
import { useGuestText } from '../lib/useGuestText'

export function useGuestPostActions() {
  const router = useRouter()
  return React.useMemo(() => {
    const target = (p: PostView) => ({ kind: (String((p as any).type).toUpperCase() === 'REEL' ? 'reel' : 'post') as 'reel' | 'post', id: String(p.id) })
    return {
      onLike: (p: PostView) => { requireAccount('like', target(p)) },
      onSave: (p: PostView) => { requireAccount('save', target(p)) },
      onShare: (p: PostView) => { const t = target(p); openGuestShare({ kind: t.kind, id: t.id }) },
      onComment: (p: PostView) => { router.push(`/post/${p.id}` as Href) },
      onPress: (p: PostView) => { router.push((String((p as any).type).toUpperCase() === 'REEL' ? `/reels/${p.id}` : `/post/${p.id}`) as Href) },
      onPressAuthor: (_id: string, handle?: string) => { if (handle) router.push(`/u/${handle}` as Href) },
      onPressTag: (tag: string) => { router.push(`/tags/${encodeURIComponent(tag)}` as Href) },
      onPressMention: (handle: string) => { router.push(`/u/${handle}` as Href) },
    }
  }, [router])
}

export function GuestPostList({ pages, empty, header, top = 0 }: {
  pages: GuestPages<GuestPost>
  empty: { title: string; message?: string }
  header?: React.ReactElement | null
  top?: number
}) {
  const t = useTheme()
  const act = useGuestPostActions()
  const { t: tx } = useGuestText()
  const rows = React.useMemo(() => pages.items.map(viewPostFrom) as PostView[], [pages.items])
  const renderItem = React.useCallback(({ item }: { item: PostView }) => (
    <PostCard
      post={item}
      onLike={act.onLike} onSave={act.onSave} onShare={act.onShare} onComment={act.onComment}
      onPress={act.onPress}
      onPressAuthor={() => act.onPressAuthor(item.author, (item as any)._author?.handle)}
      onPressTag={act.onPressTag} onPressMention={act.onPressMention}
    />
  ), [act])
  if (!rows.length) {
    return (
      <View style={{ flex: 1, paddingTop: top }}>
        {header}
        <PagesNotice state={pages.state} retryAfterSec={pages.retryAfterSec} onRetry={pages.reload} empty={empty} />
      </View>
    )
  }
  return (
    <FlashList
      data={rows}
      keyExtractor={r => r.id}
      renderItem={renderItem}
      ListHeaderComponent={header}
      onEndReachedThreshold={0.6}
      onEndReached={pages.loadMore}
      ListFooterComponent={pages.more ? <View accessibilityLabel={tx('net.more')}><Spinner /></View> : null}
      refreshControl={<RefreshControl refreshing={pages.refreshing} onRefresh={pages.refresh} tintColor={t.colors.textMuted} />}
      contentContainerStyle={{ paddingTop: top }}
    />
  )
}
