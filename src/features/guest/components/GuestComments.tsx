/* =========================================================
   Comments a guest can READ (docs/guest/BRIEF.md 4.1, AC12):
   avatar, name, time, text. No like, no reply, no menu. Under
   the list sits one row that reads "Sign up to join the
   conversation"; it opens the gate and nothing else.

   `stage` draws the same rows in the dark reel palette (the
   comments panel over a reel); otherwise the app's own theme.
   ========================================================= */
import React from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import { adapters, api, assetUrl } from '@/shared/api'
import { requireAccount } from '@/shared/session/gatePort'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Icon, Spinner, Text, Touchable } from '@/shared/ui'
import { STAGE } from '@/features/reels/components/skin'
import { useGuestPages } from '../hooks/useGuestPages'
import { useGuestText } from '../lib/useGuestText'
import type { GuestComment } from '../types'
import { PagesNotice } from './PagesState'

export function GuestComments({ postId, kind, stage = false, header }: {
  postId: string
  kind: 'post' | 'reel'
  stage?: boolean
  header?: React.ReactElement | null
}) {
  const { t } = useGuestText()
  const th = useTheme()
  const pages = useGuestPages<GuestComment>(cursor => api.guest.comments(postId, { cursor }), c => c.id, { deps: [postId] })
  const fg = stage ? STAGE.fg : undefined
  const muted = stage ? STAGE.fgMuted : undefined

  const row = ({ item }: { item: GuestComment }) => (
    <View style={styles.row} accessible accessibilityLabel={`${item.author.displayName}. ${item.body}`}>
      <Avatar uri={item.author.avatarUrl ? assetUrl(item.author.avatarUrl) : null} name={item.author.displayName} seed={item.author.id} size="sm" />
      <View style={styles.bubble}>
        <View style={styles.meta}>
          <Text variant="subhead" weight="700" color={fg} numberOfLines={1} style={styles.name} align="ui">{item.author.displayName}</Text>
          <Text variant="caption" tone={stage ? undefined : 'muted'} color={muted}>{adapters.timeAgo(item.createdAt)}</Text>
        </View>
        <Text variant="body" color={fg} align="ui">{item.body}</Text>
      </View>
    </View>
  )

  return (
    <View style={styles.fill}>
      <FlatList
        data={pages.items}
        keyExtractor={c => c.id}
        renderItem={row}
        ListHeaderComponent={header}
        onEndReachedThreshold={0.6}
        onEndReached={pages.loadMore}
        ListEmptyComponent={
          stage
            ? <Text variant="callout" color={muted} align="center" style={styles.empty}>{pages.state === 'loading' ? '' : t('reels.comments.empty')}</Text>
            : <PagesNotice state={pages.state} retryAfterSec={pages.retryAfterSec} onRetry={pages.reload} empty={{ title: t('post.comments.empty') }} />
        }
        ListFooterComponent={pages.more && pages.items.length ? <Spinner /> : null}
        contentContainerStyle={styles.list}
      />
      <Touchable
        onPress={() => { requireAccount('comment', { kind, id: postId }) }}
        accessibilityRole="button"
        accessibilityLabel={t('post.composer')}
        style={[styles.composer, { backgroundColor: stage ? STAGE.glassStrong : th.colors.surfaceSunken ?? th.colors.surface, borderColor: stage ? STAGE.fgGhost : th.colors.border }]}
      >
        <Icon name="comment" size={18} color={stage ? STAGE.fgMuted : th.colors.textMuted} />
        <Text variant="callout" tone={stage ? undefined : 'muted'} color={muted} style={styles.composerText} align="ui">{t('post.composer')}</Text>
      </Touchable>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { paddingBottom: space.md },
  row: { flexDirection: 'row', gap: space.sm2, paddingHorizontal: space.md2, paddingVertical: space.sm },
  bubble: { flex: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flexShrink: 1 },
  empty: { paddingVertical: space.xxl },
  composer: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48,
    marginHorizontal: space.md2, marginVertical: space.sm, paddingHorizontal: space.md2, borderWidth: StyleSheet.hairlineWidth, borderRadius: 0,
  },
  composerText: { flex: 1 },
})
