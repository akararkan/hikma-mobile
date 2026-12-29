/* =========================================================
   Recently deleted (Settings → Your activity → Recently deleted).

   Posts the person deleted wait here for 30 days: a thumbnail, what kind
   of post it was, the days left (no caption text, by design). Restore puts
   the post back in place with its old date; Delete forever asks first and
   is final. Empty and error states are calm; an older server without the
   list simply shows the empty state (the Activity hub hides the row).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { Image } from 'expo-image'
import { api, assetUrl } from '@/shared/api'
import { usePaged } from '@/shared/hooks/usePaged'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, ConfirmSheet, EmptyState, ErrorState, Header, Icon, ListFooter, Screen, Skeleton, Text, toast, useSheetState, useScreenInsets } from '@/shared/ui'
import type { DeletedPostRow } from '../types'
import { usePostText } from '../hooks/usePostText'
import { restorePost } from '../lib/postDelete'
import { daysLeft, featureMissing, typeKey } from '../lib/deleted'

const keyExtractor = (r: DeletedPostRow) => r.id

export default function RecentlyDeletedScreen() {
  const t = useTheme()
  const c = t.colors
  const insets = useScreenInsets()
  const { t: tx, tn } = usePostText()
  const [busy, setBusy] = React.useState<Set<string>>(() => new Set())
  const confirm = useSheetState<DeletedPostRow>()

  const list = usePaged<DeletedPostRow>(
    ({ cursor, pageSize, signal }) => api.posts.deleted.list({ cursor, limit: pageSize, signal }),
    { mode: 'cursor', pageSize: 20 },
  )

  const mark = (id: string, on: boolean) => setBusy(prev => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n })

  const restore = async (row: DeletedPostRow) => {
    if (busy.has(row.id)) return
    mark(row.id, true)
    const out = await restorePost(row.id)
    mark(row.id, false)
    if (out === 'restored') { list.remove(row.id); toast.ok(tx('post.restored')) }
    else if (out === 'gone') { list.remove(row.id); toast.info(tx('post.unavailable')) }
    else toast.error(tx('post.restoreFailed'))
  }

  const purge = async () => {
    const row = confirm.payload
    if (!row || busy.has(row.id)) return
    mark(row.id, true)
    try {
      await api.posts.deleted.purge(row.id)
      list.remove(row.id)
      confirm.close()
      toast.ok(tx('post.deletedForever'))
    } catch (e: any) {
      /* Already gone is what was asked for. */
      if (Number(e?.status) === 404) { list.remove(row.id); confirm.close() } else toast.error(tx('post.deleteFailed'))
    } finally {
      mark(row.id, false)
    }
  }

  const renderItem = ({ item }: { item: DeletedPostRow }) => {
    const left = daysLeft(item.purgeAfter)
    const working = busy.has(item.id)
    return (
      <View style={[styles.row, { paddingHorizontal: t.layout.screenPadding }]}>
        <View style={[styles.thumb, { backgroundColor: c.surfaceSunken }]}>
          {item.thumbnailUrl ? <Image source={{ uri: assetUrl(item.thumbnailUrl) }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} /> : <Icon name="file" size={22} color={c.textFaint} />}
        </View>
        <View style={styles.flex}>
          <Text variant="subhead" weight="600" numberOfLines={1} align="ui">{tx(typeKey(item.type))}</Text>
          <Text variant="footnote" tone="muted" align="ui">{left <= 0 ? tn('post.lastDay', 1) : tn('post.daysLeft', left)}</Text>
          <View style={styles.actions}>
            <Button label={tx('post.restore')} size="sm" variant="secondary" loading={working} disabled={working} onPress={() => { void restore(item) }} />
            <Button label={tx('post.deleteForever')} size="sm" variant="ghost" disabled={working} onPress={() => confirm.open(item)} />
          </View>
        </View>
      </View>
    )
  }

  const missing = featureMissing(list.error)

  return (
    <Screen>
      <Header back title={tx('post.recentlyDeleted')} />
      {list.loading && !list.items.length ? (
        <View style={{ padding: t.layout.screenPadding, gap: space.lg }}>
          {[0, 1, 2].map(i => <Skeleton key={i} height={72} />)}
        </View>
      ) : list.error && !list.items.length && !missing ? (
        <ErrorState error={list.error} onRetry={() => { void list.reload() }} />
      ) : !list.items.length ? (
        <EmptyState icon="trash" title={tx('post.deletedEmpty')} message={tx('post.deletedEmptyBody')} />
      ) : (
        <FlashList
          data={list.items}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.6}
          ListHeaderComponent={<Text variant="footnote" tone="muted" align="ui" style={{ paddingHorizontal: t.layout.screenPadding, paddingVertical: space.md }}>{tx('post.deletedHint')}</Text>}
          ListFooterComponent={<ListFooter loading={list.loadingMore} error={list.error} onRetry={list.loadMore} done={list.done} />}
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        />
      )}

      <ConfirmSheet
        visible={confirm.visible}
        onClose={confirm.close}
        title={tx('post.deleteForeverTitle')}
        message={tx('post.deleteForeverBody')}
        confirmLabel={tx('post.deleteForever')}
        cancelLabel={tx('post.cancel')}
        destructive
        initialFocus="cancel"
        loading={!!confirm.payload && busy.has(confirm.payload.id)}
        onConfirm={() => { void purge() }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: space.md, paddingVertical: space.md },
  thumb: { width: 64, height: 64, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
})
