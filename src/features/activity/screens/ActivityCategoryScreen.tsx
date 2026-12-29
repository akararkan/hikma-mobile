/* =========================================================
   Your activity: one category, one calm list (brief §6).

   App bar: back · title · count, and a grid/list toggle for reels.
   Below it: type chips (only the types that make sense), a date chip,
   a sort chip, and "Clear filters" once anything is off its default.
   The list is grouped by local day with sticky, opaque headers; reels
   can show as a 9:16 grid, chunked into rows of 3 inside the same
   sections so the headers still stick.

   Removing is instant and honest: the row leaves at once, a single
   snackbar offers Undo for 6 s (10 s with a screen reader), and only
   then is the delete sent (lib/removalQueue.ts). Deleting a comment
   asks first and cannot be undone. Removing is off while offline.
   ========================================================= */
import React from 'react'
import { AppState, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { useFocusEffect, useRouter } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useOnline } from '@/shared/hooks/useOnline'
import { localCache } from '@/shared/storage'
import {
  ActionSheet, Button, ConfirmSheet, EmptyState, ErrorState, Header, Icon, Screen, Spinner, Text,
  showToast, toast, useScreenInsets, useSheetState, type SheetAction,
} from '@/shared/ui'
import { SortFilterBar, SortFilterSheet, type SortFilterLabels } from '@/shared/ui/SortFilter'
import { useSortFilter } from '@/shared/lib/useSortFilter'
import type { SortMode } from '@/shared/lib/sortFilter'
import { useAuth } from '@/shared/session/AuthContext'
import { groupByDay, type SectionKey } from '../lib/activityDays'
import { countLabel, deviceTimeZone, localeWeekStart, sectionTitle } from '../lib/format'
import { useActivityText } from '../lib/useActivityText'
import type { ActivityKey } from '../lib/strings'
import { activityV2, type ActivityCategory, type ActivityEntry } from '../services/v2'
import {
  dayStartIso, readCachedSummary, removalQueue, undoWindowMs, useActivityList, writeCachedSummary, type ActivityFilters,
} from '../hooks/useActivityList'
import {
  CommentRow, ContentRow, GridCell, ROW_MIN_HEIGHT, SearchRow, SectionHeader, SkeletonRowV2, UnavailableRow,
} from '../components/ActivityRows'

type Item =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'row'; key: string; entry: ActivityEntry; section: SectionKey }
  | { kind: 'grid'; key: string; entries: ActivityEntry[] }
  | { kind: 'skeleton'; key: string }

const keyExtractor = (i: Item) => i.key
const getItemType = (i: Item) => i.kind
const GRID_GAP = 2
const COLUMNS = 3

/* Sort and filter: the shared module (docs/fixes/BRIEF.md §5.4). What each tab offers — "Most engaged" only where the
   server has a score (Watched: reels, posts); a type filter only where the server has types. Searches use their own
   config entry (kinds of search, not content types) and keep the newest-first order they always had. */
const OFFER: Record<ActivityCategory, { surface: 'activity' | 'activitySearch'; sorts: readonly SortMode[]; type: readonly string[] }> = {
  reels: { surface: 'activity', sorts: ['newest', 'relevant', 'oldest'], type: [] },
  posts: { surface: 'activity', sorts: ['newest', 'relevant', 'oldest'], type: [] },
  likes: { surface: 'activity', sorts: ['newest', 'oldest'], type: ['all', 'post', 'reel'] },
  comments: { surface: 'activity', sorts: ['newest', 'oldest'], type: [] },
  searches: { surface: 'activitySearch', sorts: ['newest'], type: ['all', 'text', 'hashtag'] },
}
const SERVER_SORT: Record<SortMode, ActivityFilters['sort']> = { newest: 'desc', oldest: 'asc', relevant: 'relevant' }
const TITLE: Record<ActivityCategory, ActivityKey> = {
  reels: 'activity.cat.reels', posts: 'activity.cat.posts', likes: 'activity.cat.likes', comments: 'activity.cat.comments', searches: 'activity.cat.searches',
}
const EMPTY: Record<ActivityCategory, { body: ActivityKey; action: ActivityKey; route: string }> = {
  reels: { body: 'activity.empty.reels', action: 'activity.emptyAction.reels', route: '/reels' },
  posts: { body: 'activity.empty.posts', action: 'activity.emptyAction.posts', route: '/' },
  likes: { body: 'activity.empty.likes', action: 'activity.emptyAction.likes', route: '/' },
  comments: { body: 'activity.empty.comments', action: 'activity.emptyAction.comments', route: '/' },
  searches: { body: 'activity.empty.searches', action: 'activity.emptyAction.searches', route: '/explore' },
}
const viewKey = (c: ActivityCategory) => `activity.v2.view.${c}`

/** "Now" for grouping: regroups at local midnight and when the app comes back to the foreground (edge cases 7, 8). */
function useNow(): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const d = new Date(now)
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() + 1000
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1000, next - Date.now()))
    const sub = AppState.addEventListener('change', s => { if (s === 'active') setNow(Date.now()) })
    return () => { clearTimeout(timer); sub.remove() }
  }, [now])
  return now
}

export default function ActivityCategoryScreen({ category }: { category: ActivityCategory }) {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useScreenInsets()
  const online = useOnline()
  const { width } = useWindowDimensions()
  const { t: tr, tn, lang } = useActivityText()

  const offer = OFFER[category]
  const { user } = useAuth() as any
  /* Remembered per user on this device (decision 3); a link's query string wins over it on web. */
  const sf = useSortFilter(offer.surface, { allowed: offer.sorts, persistKey: user?.id ? `activity.sortFilter.${user.id}` : undefined })
  const typeValue = sf.state.filters.type
  /* Filters the tab does not have are dropped before they reach the server (edge case 23). */
  const filters = React.useMemo<ActivityFilters>(() => ({
    type: typeValue && typeValue !== 'all' && offer.type.includes(typeValue) ? typeValue : null,
    from: sf.state.from ? dayStartIso(sf.state.from) : null,
    to: sf.state.to ? dayStartIso(sf.state.to, 1) : null,          // the whole last day: `to` is exclusive
    sort: SERVER_SORT[sf.state.sort],
  }), [typeValue, offer.type, sf.state.from, sf.state.to, sf.state.sort])
  const sfValues = React.useMemo(() => ({ type: offer.type }), [offer.type])
  const sfLabels = React.useMemo<SortFilterLabels>(() => ({
    sort: { newest: tr('activity.sort.desc'), oldest: tr('activity.sort.asc'), relevant: tr('activity.sort.relevant') },
    groups: { type: tr('activity.filter.type') },
    values: { type: { all: tr('activity.type.all'), post: tr('activity.type.post'), reel: tr('activity.type.reel'), text: tr('activity.type.text'), hashtag: tr('activity.type.hashtag') } },
  }), [tr])
  const [grid, setGrid] = React.useState<boolean>(() => category === 'reels' && localCache.get<boolean>(viewKey(category)) !== false)
  const list = useActivityList(category, filters, category === 'reels' && grid ? 45 : 30)
  /* The count line and the paused banner come from the hub's summary; opened straight from a link, fetch it once. */
  const [summary, setSummary] = React.useState(() => readCachedSummary())
  React.useEffect(() => {
    if (summary) return
    let live = true
    activityV2.summary().then(sm => { if (live) { setSummary(sm); writeCachedSummary(sm) } }).catch(() => { /* the list still works without it */ })
    return () => { live = false }
  }, [summary])
  const now = useNow()

  const rowMenu = useSheetState<ActivityEntry>()
  const sortSheet = useSheetState()
  const confirmDelete = useSheetState<ActivityEntry>()
  const [deleting, setDeleting] = React.useState(false)

  /* Leaving the screen sends a pending batch now; coming back sends anything a closed app left behind. */
  useFocusEffect(React.useCallback(() => {
    void removalQueue().resume()
    return () => { void removalQueue().flush() }
  }, []))

  const timeZone = React.useMemo(() => deviceTimeZone(), [])
  const weekStart = React.useMemo(() => {
    let loc = 'en'
    try { loc = Intl.DateTimeFormat().resolvedOptions().locale || 'en' } catch { /* keep en */ }
    return localeWeekStart(loc)
  }, [])
  /* A device clock more than 5 minutes off groups by the server's time instead (edge case 9). */
  const groupNow = list.serverTime && Math.abs(list.serverTime - now) > 5 * 60_000 ? list.serverTime : now
  const showGrid = category === 'reels' && grid

  const cellWidth = Math.floor((width - t.layout.screenPadding * 2 - GRID_GAP * (COLUMNS - 1)) / COLUMNS)

  const data = React.useMemo<Item[]>(() => {
    if (list.status === 'loading' && !list.items.length) {
      return Array.from({ length: 8 }, (_, i) => ({ kind: 'skeleton' as const, key: `sk${i}` }))
    }
    const out: Item[] = []
    if (filters.sort === 'relevant') {
      /* Ranked by engagement, not time: one list with no day headers. Each row still shows its own day. */
      const sectionOf = (e: ActivityEntry) => groupByDay([e], groupNow, { timeZone, weekStart })[0]?.key ?? 'older'
      if (showGrid) {
        for (let i = 0; i < list.items.length; i += COLUMNS) {
          const chunk = list.items.slice(i, i + COLUMNS)
          out.push({ kind: 'grid', key: `g:${chunk.map(e => e.id).join(',')}`, entries: chunk })
        }
      } else {
        for (const e of list.items) out.push({ kind: 'row', key: `r:${e.id}`, entry: e, section: sectionOf(e) as SectionKey })
      }
      return out
    }
    for (const s of groupByDay(list.items, groupNow, { timeZone, weekStart })) {
      out.push({ kind: 'header', key: `h:${s.key}:${out.length}`, title: sectionTitle(s.key, lang, groupNow, timeZone) })
      if (showGrid) {
        for (let i = 0; i < s.items.length; i += COLUMNS) {
          const chunk = s.items.slice(i, i + COLUMNS)
          out.push({ kind: 'grid', key: `g:${chunk.map(e => e.id).join(',')}`, entries: chunk })
        }
      } else {
        for (const e of s.items) out.push({ kind: 'row', key: `r:${e.id}`, entry: e, section: s.key })
      }
    }
    return out
  }, [list.items, list.status, groupNow, timeZone, weekStart, lang, showGrid, filters.sort])

  const stickyIndices = React.useMemo(() => data.flatMap((d, i) => (d.kind === 'header' ? [i] : [])), [data])

  /* ── actions ─────────────────────────────────────────────────────── */
  const remove = React.useCallback((e: ActivityEntry) => {
    if (!online) { toast.warn(tr('activity.offlineRemove')); return }
    const n = removalQueue().remove(category, e.id, e)
    showToast(tn('activity.removed', n), 'info', { action: { label: tr('activity.undo'), onPress: () => { removalQueue().undo() } }, duration: undoWindowMs() })
  }, [online, category, tr, tn])

  const deleteComment = async () => {
    const e = confirmDelete.payload
    if (!e) return
    if (!online) { toast.warn(tr('activity.offlineRemove')); return }
    setDeleting(true)
    const ok = await removalQueue().now('comments', e.id, e)
    setDeleting(false)
    confirmDelete.close()
    if (ok) { list.drop(e.id); toast.ok(tr('activity.commentDeleted')) } else toast.error(tr('activity.removeFailed'))
  }

  const open = React.useCallback((e: ActivityEntry) => {
    if (category === 'searches') {
      const term = e.search?.term ?? ''
      if (e.search?.kind === 'hashtag') router.push(`/tags/${encodeURIComponent(term.replace(/^#/, ''))}` as never)
      else router.push(`/explore?q=${encodeURIComponent(term)}` as never)
      return
    }
    if (category === 'comments') {
      const postId = e.comment?.postId ?? e.content?.id
      if (e.available && postId) router.push(`/posts/${postId}?focus=comment` as never)
      else rowMenu.open(e)
      return
    }
    if (!e.available || !e.content) { rowMenu.open(e); return }
    const id = e.content.id
    const kind = e.content.kind
    router.push((kind === 'reel' ? `/reels/${id}` : kind === 'research' ? `/research/${id}` : kind === 'question' ? `/qna/${id}` : `/posts/${id}`) as never)
  }, [category, router, rowMenu])

  const more = React.useCallback((e: ActivityEntry) => {
    /* A search term and an unavailable row have one action: their visible X button removes at once. */
    if (category === 'searches' || (!e.available && category !== 'comments')) { remove(e); return }
    rowMenu.open(e)
  }, [category, remove, rowMenu])

  const menuActions = (e: ActivityEntry | undefined): SheetAction[] => {
    if (!e) return []
    if (category === 'comments') {
      return [
        { label: tr('activity.menu.open'), icon: 'external', onPress: () => open(e), hidden: !e.available },
        { label: tr('activity.menu.deleteComment'), icon: 'trash', destructive: true, onPress: () => confirmDelete.open(e) },
      ]
    }
    return [
      { label: tr('activity.menu.open'), icon: 'external', onPress: () => open(e), hidden: !e.available },
      { label: tr(category === 'likes' ? 'activity.menu.removeLike' : 'activity.menu.remove'), icon: category === 'likes' ? 'heart' : 'trash', destructive: true, onPress: () => remove(e) },
    ]
  }

  /* ── render ──────────────────────────────────────────────────────── */
  const renderItem = React.useCallback(({ item }: { item: Item }) => {
    switch (item.kind) {
      case 'header': return <SectionHeader title={item.title} />
      case 'skeleton': return <SkeletonRowV2 />
      case 'grid': return (
        <View style={[styles.gridRow, { paddingHorizontal: t.layout.screenPadding }]}>
          {item.entries.map(e => <GridCell key={e.id} entry={e} width={cellWidth} onOpen={open} onMore={more} />)}
        </View>
      )
      case 'row': {
        const Row = category === 'comments' ? CommentRow : category === 'searches' ? SearchRow : item.entry.available ? ContentRow : UnavailableRow
        return <Row entry={item.entry} section={item.section} timeZone={timeZone} onOpen={open} onMore={more} />
      }
    }
  }, [category, timeZone, open, more, cellWidth, t.layout.screenPadding])

  const active = !sf.isDefault
  const totalCount = summary?.counts?.[category]

  const chips = (
    <View style={{ paddingHorizontal: t.layout.screenPadding, paddingBottom: space.xs }}>
      <SortFilterBar surface={offer.surface} sf={sf} labels={sfLabels} values={sfValues} onOpen={sortSheet.open} />
    </View>
  )

  const banner = summary?.historyPaused && (category === 'reels' || category === 'posts' || category === 'searches') ? (
    <View style={[styles.banner, { backgroundColor: c.accentSofter, borderColor: c.accentSoft, marginHorizontal: t.layout.screenPadding }]}>
      <Icon name="pause" size={16} color={c.accentText} />
      <Text variant="footnote" align="ui" style={styles.flex}>{tr('activity.pausedBanner')}</Text>
    </View>
  ) : list.offline && list.items.length ? (
    <View style={[styles.banner, { backgroundColor: c.surface, borderColor: c.border, marginHorizontal: t.layout.screenPadding }]}>
      <Icon name="offline" size={16} color={c.textSecondary} />
      <Text variant="footnote" tone="secondary" align="ui" style={styles.flex}>{tr('activity.offline')}</Text>
    </View>
  ) : null

  const footer = list.status === 'loadingMore' ? (
    <View style={styles.footer}><Spinner /></View>
  ) : list.status === 'error-soft' ? (
    <View style={[styles.footer, styles.footerRow]}>
      <Text variant="footnote" tone="secondary" align="ui">{tr('activity.loadMoreFailed')}</Text>
      <Button label={tr('activity.retry')} size="sm" variant="tinted" onPress={() => void list.retry()} />
    </View>
  ) : list.done && list.items.length ? (
    <View style={styles.footer}>
      <Text variant="footnote" tone="muted" align="center">{tr('activity.end')} · {tn('activity.items', list.items.length)}</Text>
    </View>
  ) : null

  let body: React.ReactNode
  if (list.status === 'error' && !list.items.length) {
    body = (
      <ErrorState error={list.error} title={list.rateLimited ? tr('activity.errorBusy') : list.offline ? tr('activity.offline') : tr('activity.errorTitle')} onRetry={() => void list.retry()} />
    )
  } else if (list.status === 'empty') {
    body = active ? (
      /* Clear resets the filters and keeps the sort (§5.2); a sort alone cannot empty a list. */
      <EmptyState title={tr('activity.filtersEmpty')} actionLabel={tr('activity.clearFilters')} onAction={sf.clear} />
    ) : (
      <EmptyState title={tr('activity.emptyTitle')} message={tr(EMPTY[category].body)} actionLabel={tr(EMPTY[category].action)} onAction={() => router.push(EMPTY[category].route as never)} />
    )
  } else {
    body = (
      <FlashList
        data={data}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        stickyHeaderIndices={stickyIndices}
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.8}
        ListHeaderComponent={banner}
        ListFooterComponent={footer}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        refreshControl={<RefreshControl refreshing={list.status === 'refreshing'} onRefresh={() => void list.refresh()} tintColor={c.accent} colors={[c.accent]} />}
      />
    )
  }

  return (
    <Screen background="plain">
      <Header
        back
        title={tr(TITLE[category])}
        subtitle={totalCount != null ? tn('activity.items', totalCount, { count: countLabel(totalCount, summary?.countCap) }) : undefined}
        actions={category === 'reels' ? [{
          icon: grid ? 'list' : 'grid',
          label: tr(grid ? 'activity.view.list' : 'activity.view.grid'),
          onPress: () => { setGrid(g => { localCache.set(viewKey(category), !g); return !g }) },
        }] : undefined}
        below={list.status === 'empty' && !active ? undefined : chips}
      />
      {/* While a new sort or filter loads, the previous list stays, dimmed, until its first page arrives. */}
      <View style={[styles.flex, list.status === 'loading' && list.items.length ? styles.stale : null]}>{body}</View>

      <ActionSheet
        visible={rowMenu.visible}
        onClose={rowMenu.close}
        title={rowMenu.payload?.available ? (rowMenu.payload.content?.caption?.split('\n')[0]?.slice(0, 80) || rowMenu.payload.content?.author?.name || undefined) : tr('activity.unavailable')}
        actions={menuActions(rowMenu.payload ?? undefined)}
      />
      <SortFilterSheet visible={sortSheet.visible} onClose={sortSheet.close} surface={offer.surface} sf={sf}
        labels={sfLabels} allowed={offer.sorts} values={sfValues} />
      <ConfirmSheet
        visible={confirmDelete.visible}
        onClose={confirmDelete.close}
        title={tr('activity.deleteCommentTitle')}
        message={tr('activity.deleteCommentBody')}
        confirmLabel={tr('activity.delete')}
        destructive
        loading={deleting}
        onConfirm={() => void deleteComment()}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, paddingBottom: space.sm },
  gridRow: { flexDirection: 'row', gap: GRID_GAP, paddingBottom: GRID_GAP },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, marginVertical: space.sm, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  footer: { paddingVertical: space.xl, alignItems: 'center', justifyContent: 'center', minHeight: ROW_MIN_HEIGHT },
  footerRow: { flexDirection: 'row', gap: space.md },
  stale: { opacity: 0.5 },
})

