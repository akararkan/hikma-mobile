/* =========================================================
   Tag page (v2) — a tag as a browsable TOPIC (spec §4.6).

     name · post count (approved, visible items only — compact,
     per locale) · optional description in the reader's language ·
     Follow · related tags · Top / Recent tabs · All / Reels / Photos

   The Top tab is ranked by the same engine as search with the tag
   as an exact intent; Recent is newest-first. Restricted and
   pending-review tags say so, quietly; hidden and banned tags never
   reach this screen (the server answers 404 and TagPageEntry falls
   back — see its note).

   Questions and research with this tag live in the legacy tag feed,
   so a row links there (`?legacy=1`) instead of pretending they do
   not exist.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { useApiInfinite, useApiMutation } from '@/shared/query/hooks'
import { useAuthGate } from '@/shared/session/AuthContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  Button, Chip, ChipRail, Divider, EmptyState, ErrorState, Header, ListFooter, Screen, Skeleton, Text, TouchableRow, Icon, toast,
} from '@/shared/ui'
import { href } from '@/features/search/components/pushHit'
import { EngineContentRow, StatusHint, contentPath } from '@/features/search/components/EngineRows'
import { engineKeys } from '../hooks/engine'
import { useSearchText } from '../hooks/useSearchText'
import type { EngineType } from '../lib/tabs'
import type { EngineContentItem, TagCard, TagPageHeader } from '../types/engine'
import { isPostDeleted, subscribeToPostDeletes } from '@/features/feeds/components/postTombstones'

type Tab = 'top' | 'recent'
const FILTERS: { value: EngineType; key: 'tag.page.all' | 'tag.page.reels' | 'tag.page.photos' }[] = [
  { value: 'all', key: 'tag.page.all' }, { value: 'reels', key: 'tag.page.reels' }, { value: 'photos', key: 'tag.page.photos' },
]

const keyOf = (i: EngineContentItem) => `${i.contentType}:${i.id}`
const Sep = () => <Divider inset={16} />

export default function TagPageV2Screen({ header, onReload }: { header: TagPageHeader; onReload: () => void }) {
  const t = useTheme()
  const router = useRouter()
  const gate = useAuthGate()
  const { s, sc, lang } = useSearchText()
  const [tab, setTab] = React.useState<Tab>('top')
  const [type, setType] = React.useState<EngineType>('all')
  const [following, setFollowing] = React.useState(header.following)
  const key = header.key

  const list = useApiInfinite<EngineContentItem>(
    engineKeys.tagContent(key, tab, type),
    async (cursor, signal) => {
      const res = await api.tagEngine.content(key, { tab, type, cursor, limit: 20, signal })
      /* The tag card (description) rides on every page; the first one is read below. */
      return { items: res.items, nextCursor: res.nextCursor, tag: res.tag } as { items: EngineContentItem[]; nextCursor: string | null; tag: TagCard }
    },
    { staleTime: 60_000 },
  )
  /* A post deleted anywhere in the app leaves this page at once, not after the 60 s cache. */
  const [, bumpDeletes] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => subscribeToPostDeletes(() => bumpDeletes()), [])
  const seen = new Set<string>()
  const items = list.items.filter(i => {
    const k = keyOf(i)
    if (seen.has(k) || isPostDeleted((i as any).id)) return false
    seen.add(k)
    return true
  })
  const card = (list.query.data?.pages as { tag?: TagCard }[] | undefined)?.[0]?.tag
  const description = card?.description?.[lang] ?? card?.description?.en ?? ''

  const toggle = useApiMutation(async (next: boolean) => {
    if (next) await api.tagEngine.follow(key); else await api.tagEngine.unfollow(key)
    return next
  }, {
    onSuccess: next => setFollowing(next),
    onError: e => toast.error(errorText(e)),
  })

  const onOpen = React.useCallback((i: EngineContentItem) => router.push(href(contentPath(i))), [router])
  const onTag = React.useCallback((k: string) => router.push(href(`/tags/${encodeURIComponent(k)}`)), [router])
  const renderItem = React.useCallback(({ item, index }: { item: EngineContentItem; index: number }) => (
    <EngineContentRow item={item} position={index} onOpen={onOpen} onTag={onTag} />
  ), [onOpen, onTag])

  const limited = header.status === 'RESTRICTED' || header.status === 'PENDING_REVIEW'

  const hero = (
    <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.lg, gap: space.sm }}>
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <Text variant="title2" serif numberOfLines={2}>{header.displayName}</Text>
          <Text variant="footnote" tone="muted">{sc('tag.page.posts', header.postCount)}</Text>
        </View>
        {header.followEnabled && gate === 'allow' ? (
          <Button
            label={following ? s('tag.unfollow') : s('tag.follow')}
            variant={following ? 'secondary' : 'primary'}
            size="sm"
            loading={toggle.pending}
            onPress={() => { void toggle.run(!following).catch(() => {}) }}
          />
        ) : null}
      </View>
      {description ? <Text variant="subhead">{description}</Text> : null}
      {limited ? <StatusHint status={header.status} /> : null}
      {header.relatedTags.length ? (
        <View style={{ marginHorizontal: -t.layout.screenPadding, gap: space.xs2 }}>
          <Text variant="caption" tone="muted" caps={false} style={{ paddingHorizontal: t.layout.screenPadding }}>{s('tag.page.related')}</Text>
          <ChipRail>
            {header.relatedTags.slice(0, 10).map(x => <Chip key={x.key} label={x.displayName} icon="hash" onPress={() => onTag(x.key)} />)}
          </ChipRail>
        </View>
      ) : null}
      <View style={styles.tabs} accessibilityRole="tablist">
        {(['top', 'recent'] as Tab[]).map(k => (
          <Chip key={k} label={s(k === 'top' ? 'tag.page.top' : 'tag.page.recent')} selected={tab === k} onPress={() => setTab(k)} />
        ))}
      </View>
      <View style={{ marginHorizontal: -t.layout.screenPadding }}>
        <ChipRail>
          {FILTERS.map(f => <Chip key={f.value} size="sm" label={s(f.key)} selected={type === f.value} onPress={() => setType(f.value)} />)}
        </ChipRail>
      </View>
    </View>
  )

  const elsewhere = (
    <TouchableRow onPress={() => router.push(href({ pathname: '/tags/[tag]', params: { tag: key, legacy: '1' } }))} accessibilityLabel={s('tag.page.elsewhere')}>
      <View style={[styles.elsewhere, { paddingHorizontal: t.layout.screenPadding }]}>
        <Icon name="qna" size={18} color={t.colors.textMuted} />
        <Text variant="subhead" style={styles.flex}>{s('tag.page.elsewhere')}</Text>
        <Icon name="forward" size={14} color={t.colors.textMuted} />
      </View>
    </TouchableRow>
  )

  return (
    <Screen>
      <Header back title={header.displayName} border />
      {list.loading && !items.length ? (
        <View style={{ padding: t.layout.screenPadding, gap: space.lg }}>
          <Skeleton height={28} width="60%" /><Skeleton height={64} /><Skeleton height={64} /><Skeleton height={64} />
        </View>
      ) : list.error && !items.length ? (
        <ErrorState error={list.error} onRetry={() => { void list.refresh(); onReload() }} />
      ) : (
        <FlashList
          data={items}
          keyExtractor={keyOf}
          getItemType={i => i.contentType}
          renderItem={renderItem}
          onEndReachedThreshold={0.6}
          onEndReached={list.loadMore}
          ItemSeparatorComponent={Sep}
          ListHeaderComponent={hero}
          ListEmptyComponent={<EmptyState icon="hash" title={s('tag.page.empty')} message="" />}
          ListFooterComponent={
            <View>
              {items.length ? <ListFooter loading={list.loadingMore} error={null} onRetry={list.loadMore} done={!list.hasMore} doneLabel="End of results" /> : null}
              <Divider />
              {elsewhere}
              <View style={{ height: space.xxxl }} />
            </View>
          }
        />
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tabs: { flexDirection: 'row', gap: space.sm, paddingTop: space.sm },
  elsewhere: { flexDirection: 'row', alignItems: 'center', gap: space.md, height: 52 },
})
