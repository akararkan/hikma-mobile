/* =========================================================
   Your activity: manage my posts, comments and likes (route
   /activity/manage). BRIEF docs/activity-manage/BRIEF.md §4.

   Three tabs with counts (Posts · Comments · Likes), a chip row
   (Newest/Oldest, Type, Dates, Select), month-grouped rows with a
   "…" menu, Select mode with bulk Delete or Unlike, an Undo toast
   for 10 seconds, calm rows for items that are no longer available,
   and the Recently deleted link at the bottom.

   One set of rules. Every action calls the server rule that the
   single action calls (owner check, soft delete, moderation lock):

     Posts      delete = the app's post delete with Undo (one item) or
                one bulk request + one bulk restore (many); edit and
                "Change who can see it" open the existing edit screen.
     Comments   delete is physical and takes its replies with it, so
                it waits for the Undo window (lib/removalQueue, D8).
                Edit is the existing EditCommentSheet.
     Likes      unlike waits for the Undo window too (a like that is
                put back would notify its author again).
     Stories    appear under Posts; delete only, for good, no Undo.

   The tab and the filters are remembered while the page is open;
   the selection is cleared on a tab or filter change (E4); only the
   selected rows are ever sent (E5). A tab keeps its rows when you
   leave it and come back.
   ========================================================= */
import React from 'react'
import { AppState, BackHandler, RefreshControl, StyleSheet, View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useFocusEffect, useRouter } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useOnline } from '@/shared/hooks/useOnline'
import { localCache } from '@/shared/storage'
import {
  ActionSheet, Button, ConfirmSheet, EmptyState, ErrorState, Header, Icon, Screen, Spinner, Text, Touchable,
  showToast, toast, useScreenInsets, useSheetState, type SheetAction,
} from '@/shared/ui'
import { subscribeToPostDeletes, subscribeToPostRestores } from '@/features/feeds/components/postTombstones'
import { deletePost } from '@/features/posts/lib/postDelete'
import { EditCommentSheet } from '@/features/posts/components/EditCommentSheet'
import { deviceTimeZone } from '../lib/format'
import {
  confirmPlan, menuPlan, openTarget, pendingMessage, queueCategoryOf, queueIdOf, resultMessage, undoMessage,
  type MenuAction,
} from '../lib/manageBulk'
import { defaultFilters, filtersKey, hasActiveFilters, clearChips, type ManageFilters } from '../lib/manageFilters'
import { groupByMonth } from '../lib/manageList'
import {
  isSelectable, noSelection, pick, prune, selectAll, deselectAll, tabBySwipe, toggle, type Selection,
} from '../lib/manageSelection'
import { isManageTab, rowKey, type ManageItem, type ManageSummary, type ManageTab } from '../lib/manageWire'
import { useManageText } from '../lib/useManageText'
import type { ManageKey } from '../lib/manageStrings'
import { activityManage } from '../services/manage'
import { MANAGE_UNDO_MS, manageQueue } from '../hooks/manageQueue'
import { bulkPostFlow, setBulkPostHandlers } from '../hooks/manageBulkPosts'
import { useManageList, type ManageListApi } from '../hooks/useManageList'
import { ManageFilterBar } from '../components/ManageFilters'
import { ManageRow, ManageMonthHeader, ManageSkeletonRow, MANAGE_ROW_MIN, monthTitle } from '../components/ManageRows'
import { ManageBulkBar, ManageTabs } from '../components/ManageTabs'

type Row =
  | { kind: 'header'; key: string; title: string }
  | { kind: 'row'; key: string; item: ManageItem }
  | { kind: 'skeleton'; key: string }

const keyExtractor = (r: Row) => r.key
const getItemType = (r: Row) => r.kind
const SUMMARY_KEY = 'activity.manage.summary'
const SUMMARY_TTL = 7 * 24 * 3600 * 1000
type Counts = Partial<Record<ManageTab, number>>

export default function ActivityManageScreen({ initialTab }: { initialTab?: string }) {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useScreenInsets()
  const online = useOnline()
  const { t: tr, tn, lang } = useManageText()
  const timeZone = React.useMemo(() => deviceTimeZone(), [])

  /* ── what is remembered while the page is open ─────────────────── */
  const [tab, setTab] = React.useState<ManageTab>(isManageTab(initialTab) ? initialTab : 'posts')
  const [filters, setFilters] = React.useState<Record<ManageTab, ManageFilters>>(() => ({ posts: defaultFilters(), comments: defaultFilters(), likes: defaultFilters() }))
  const [selecting, setSelecting] = React.useState(false)
  const [selection, setSelection] = React.useState<Selection>(noSelection)

  const posts = useManageList('posts', filters.posts, tab === 'posts', timeZone)
  const comments = useManageList('comments', filters.comments, tab === 'comments', timeZone)
  const likes = useManageList('likes', filters.likes, tab === 'likes', timeZone)
  const lists: Record<ManageTab, ManageListApi> = { posts, comments, likes }
  const listsRef = React.useRef(lists)
  React.useEffect(() => { listsRef.current = lists })
  const cur = lists[tab]
  const curFilters = filters[tab]

  /* ── counts ─────────────────────────────────────────────────────── */
  const [summary, setSummary] = React.useState<{ counts: Counts; cap: number } | null>(() => {
    const s = localCache.get<ManageSummary>(SUMMARY_KEY)
    return s ? { counts: s.counts, cap: s.countCap } : null
  })
  const loadSummary = React.useCallback(async () => {
    try {
      const s = await activityManage.summary()
      setSummary({ counts: s.counts, cap: s.countCap })
      localCache.set(SUMMARY_KEY, s, SUMMARY_TTL)
    } catch { /* the tabs still work; the counts stay as they were */ }
  }, [])
  const summaryTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleSummary = React.useCallback((ms = 1200) => {
    if (summaryTimer.current) clearTimeout(summaryTimer.current)
    summaryTimer.current = setTimeout(() => { summaryTimer.current = null; void loadSummary() }, ms)
  }, [loadSummary])
  React.useEffect(() => () => { if (summaryTimer.current) clearTimeout(summaryTimer.current) }, [])
  /** Rows left at once: the tab count follows (the server's number replaces it a moment later). */
  const adjustCount = React.useCallback((which: ManageTab, delta: number) => {
    setSummary(s => {
      if (!s) return s
      const n = s.counts[which]
      if (n == null || n >= s.cap) return s            // at the cap it says "10K+": nothing to count down
      return { ...s, counts: { ...s.counts, [which]: Math.max(0, n + delta) } }
    })
  }, [])

  /* ── sheets ─────────────────────────────────────────────────────── */
  const menu = useSheetState<ManageItem>()
  const confirm = useSheetState<{ items: ManageItem[] }>()
  const [editing, setEditing] = React.useState<ManageItem | null>(null)
  const [editVisible, setEditVisible] = React.useState(false)

  /* ── the deferred-commit queue (comments and likes) ────────────── */
  const needsRefresh = React.useRef(false)
  useFocusEffect(React.useCallback(() => {
    void manageQueue().resume()
    void loadSummary()
    if (needsRefresh.current) { needsRefresh.current = false; void listsRef.current[tab].refresh() }
    return () => { void manageQueue().flush() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on screen focus only; `tab` is read from the closure at that moment
  }, [loadSummary]))

  /* Leaving for the background sends what is waiting (the person chose to remove it). */
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s !== 'active') void manageQueue().flush() })
    return () => sub.remove()
  }, [])

  React.useEffect(() => manageQueue().subscribe((ev) => {
    if (ev.type === 'committed') {
      const skipped = ev.outcome?.skipped ?? 0
      if (skipped > 0) toast.warn(tr('manage.toast.doneSkipped', { done: ev.outcome?.done ?? 0, skipped }))
      scheduleSummary(300)
    } else if (ev.type === 'failed') {
      toast.error(tr('manage.toast.removeFailed'))
      scheduleSummary(300)
    } else if (ev.type === 'undone') {
      scheduleSummary(300)
    }
  }), [tr, scheduleSummary])

  /* A post deleted or restored anywhere else (the post screen, another list) shows here at once. */
  React.useEffect(() => {
    const off1 = subscribeToPostDeletes(id => { listsRef.current.posts.removeKeys(new Set([rowKey('post', id), rowKey('reel', id)])); scheduleSummary() })
    const off2 = subscribeToPostRestores(() => { void listsRef.current.posts.refresh(); scheduleSummary() })
    return () => { off1(); off2() }
  }, [scheduleSummary])

  /* ── bulk delete of posts (server-first, Undo = one restore) ───── */
  React.useEffect(() => {
    setBulkPostHandlers({
      onDeleted: (result, undo) => {
        const m = resultMessage(lang, 'deleted', result)
        showToast(m.text, m.partial ? 'warn' : 'ok', {
          duration: MANAGE_UNDO_MS,
          action: result.restorableIds.length ? { label: tr('manage.undo'), onPress: undo } : undefined,
        })
        if (result.skipped > 0) void listsRef.current.posts.refresh()
        scheduleSummary(300)
      },
      onDeleteFailed: (_e, items) => {
        listsRef.current.posts.putBack(items)
        toast.error(tr('manage.toast.deleteFailed'))
        scheduleSummary(300)
      },
      onUndone: (result) => {
        const m = undoMessage(lang, result)
        showToast(m.text, m.tone === 'ok' ? 'ok' : 'warn')
        void listsRef.current.posts.refresh()
        scheduleSummary(300)
      },
      onUndoFailed: () => { toast.error(tr('manage.toast.undoFailed')) },
    })
    return () => setBulkPostHandlers(null)
  }, [lang, tr, scheduleSummary])

  /* ── actions ────────────────────────────────────────────────────── */
  const exitSelect = React.useCallback(() => { setSelecting(false); setSelection(noSelection) }, [])

  const execute = React.useCallback((items: ManageItem[]) => {
    if (!items.length) return
    const which = items[0]!.tab
    if (!online) { toast.warn(tr('manage.toast.offline')); return }
    exitSelect()
    const keys = new Set(items.map(i => i.key))
    if (which === 'posts') {
      listsRef.current.posts.removeKeys(keys)
      adjustCount('posts', -items.length)
      const only = items.length === 1 ? items[0]! : null
      if (only && only.kind !== 'story') {
        /* One post or reel: the app's own delete with its Undo toast (the same code as the post's own menu). */
        void deletePost(only.id, { reel: only.kind === 'reel' }).then(r => { if (r === 'deleted') scheduleSummary(300) })
      } else {
        void bulkPostFlow.delete(items)
      }
      return
    }
    /* Comments and likes: leave at once, sent when the Undo window ends. */
    const q = manageQueue()
    const category = queueCategoryOf(which)
    for (const it of items) q.remove(category, queueIdOf(it), it)
    adjustCount(which, -items.length)
    showToast(pendingMessage(lang, q.pending()), 'info', {
      duration: MANAGE_UNDO_MS,
      action: { label: tr('manage.undo'), onPress: () => { q.undo() } },
    })
  }, [online, tr, lang, exitSelect, adjustCount, scheduleSummary])

  const open = React.useCallback((item: ManageItem, mode: 'row' | 'post' = 'row') => {
    const target = openTarget(item.tab, item, mode)
    if (target) router.push(target.path as never)
  }, [router])

  const askDelete = React.useCallback((items: ManageItem[]) => { confirm.open({ items }) }, [confirm])

  const runMenu = React.useCallback((action: MenuAction, item: ManageItem) => {
    switch (action) {
      case 'open': open(item, 'row'); break
      case 'openPost': open(item, 'post'); break
      case 'edit':
        if (item.tab === 'comments') { setEditing(item); setEditVisible(true) } else { needsRefresh.current = true; router.push(`/post/${item.id}/edit` as never) }
        break
      case 'changeAudience': needsRefresh.current = true; router.push(`/post/${item.id}/edit` as never); break
      case 'delete': askDelete([item]); break
      case 'unlike':
      case 'remove': execute([item]); break
    }
  }, [open, router, askDelete, execute])

  const menuActions = (item: ManageItem | null): SheetAction[] => {
    if (!item) return []
    const label: Record<MenuAction, ManageKey> = {
      open: 'manage.action.open', openPost: 'manage.action.openPost', edit: 'manage.action.edit', delete: 'manage.action.delete',
      changeAudience: 'manage.action.changeAudience', unlike: 'manage.action.unlike', remove: 'manage.action.remove',
    }
    const icon: Record<MenuAction, SheetAction['icon']> = {
      open: 'external', openPost: 'external', edit: 'edit', delete: 'trash', changeAudience: 'lock', unlike: 'heart', remove: 'close',
    }
    return menuPlan(item.tab, item).map(a => ({
      label: tr(label[a]), icon: icon[a], destructive: a === 'delete', onPress: () => runMenu(a, item),
    }))
  }

  /* ── tab, filters, selection ───────────────────────────────────── */
  const changeTab = React.useCallback((next: ManageTab) => {
    if (next === tab) return
    setTab(next)
    setSelection(noSelection)           // E4: a tab change clears the selection
  }, [tab])

  const changeFilters = React.useCallback((f: ManageFilters) => {
    setFilters(all => (filtersKey(tab, all[tab]) === filtersKey(tab, f) ? all : { ...all, [tab]: f }))
    setSelection(noSelection)           // the rows are about to be replaced
  }, [tab])

  /* A row that left the list (refresh, deleted elsewhere) falls out of the selection. */

  const liveSelection = React.useMemo(() => prune(selection, cur.items), [selection, cur.items])

  const onToggle = React.useCallback((item: ManageItem) => {
    setSelection(s => {
      const r = toggle(s, item.key)
      if (r.capped) toast.warn(tr('manage.limit100'))
      return r.next
    })
  }, [tr])

  /* Select all on THIS screen (the rows loaded now), up to 100; once everything on screen is picked it turns into Deselect all. */
  const allPicked = cur.items.some(isSelectable) && cur.items.filter(isSelectable).every(i => liveSelection.has(i.key))
  const onSelectAll = () => {
    if (allPicked) { setSelection(deselectAll(liveSelection, cur.items)); return }
    const r = selectAll(liveSelection, cur.items)
    if (r.capped) toast.warn(tr('manage.limit100'))
    setSelection(r.next)
  }

  /* Android back leaves Select mode before it leaves the page. */
  useFocusEffect(React.useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (selecting) { exitSelect(); return true } return false })
    return () => sub.remove()
  }, [selecting, exitSelect]))

  const swipe = React.useMemo(() => Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-28, 28])
    .failOffsetY([-18, 18])
    .onEnd(e => {
      const next = tabBySwipe(tab, e.translationX, e.translationY, t.isRTL)
      if (next) changeTab(next)
    }), [tab, t.isRTL, changeTab])

  /* ── render ─────────────────────────────────────────────────────── */
  const [nowDay] = React.useState(() => Math.floor(Date.now() / 86_400_000) * 86_400_000 + 43_200_000)
  const data = React.useMemo<Row[]>(() => {
    if ((cur.status === 'loading' || cur.status === 'idle') && !cur.items.length) return Array.from({ length: 8 }, (_, i) => ({ kind: 'skeleton' as const, key: `sk${i}` }))
    const out: Row[] = []
    for (const g of groupByMonth(cur.items, timeZone)) {
      out.push({ kind: 'header', key: `h:${g.key}`, title: monthTitle(g.key, '') })
      for (const item of g.items) out.push({ kind: 'row', key: `r:${item.key}`, item })
    }
    return out
  }, [cur.items, cur.status, timeZone])
  const stickyIndices = React.useMemo(() => data.flatMap((d, i) => (d.kind === 'header' ? [i] : [])), [data])

  const removeUnavailable = React.useCallback((item: ManageItem) => execute([item]), [execute])
  const renderItem = React.useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'header') return <ManageMonthHeader title={item.title} />
    if (item.kind === 'skeleton') return <ManageSkeletonRow />
    return (
      <ManageRow
        item={item.item}
        selecting={selecting}
        selected={liveSelection.has(item.item.key)}
        selectable={isSelectable(item.item)}
        timeZone={timeZone}
        nowDay={nowDay}
        onPress={open}
        onMore={menu.open}
        onToggle={onToggle}
        onRemoveUnavailable={removeUnavailable}
      />
    )
  }, [selecting, liveSelection, timeZone, nowDay, open, menu.open, onToggle, removeUnavailable])

  const filtered = hasActiveFilters(curFilters)
  const empty = {
    posts: 'manage.empty.posts', comments: 'manage.empty.comments', likes: 'manage.empty.likes',
  } as const

  const deletedLink = (
    <Touchable onPress={() => router.push('/activity/deleted' as never)} feedback="dim" accessibilityRole="button"
      accessibilityLabel={`${tr('manage.recentlyDeleted')}. ${tr('manage.recentlyDeletedHint')}`} style={[styles.deleted, { borderTopColor: c.separator, paddingHorizontal: t.layout.screenPadding }]}>
      <Icon name="trash" size={18} color={c.textSecondary} />
      <View style={styles.flex}>
        <Text variant="body" weight="600" align="ui">{tr('manage.recentlyDeleted')}</Text>
        <Text variant="footnote" tone="muted" align="ui">{tr('manage.recentlyDeletedHint')}</Text>
      </View>
      <Icon name={t.isRTL ? 'back' : 'forward'} size={16} color={c.textFaint} />
    </Touchable>
  )

  const footer = (
    <View>
      {cur.status === 'loadingMore' ? <View style={styles.footer}><Spinner /></View>
        : cur.status === 'error-soft' ? (
          <View style={[styles.footer, styles.footerRow]}>
            <Text variant="footnote" tone="secondary" align="ui">{tr('manage.loadMoreFailed')}</Text>
            <Button label={tr('manage.retry')} size="sm" variant="tinted" onPress={() => void cur.retry()} />
          </View>
        ) : cur.done && cur.items.length ? (
          <View style={styles.footer}><Text variant="footnote" tone="muted" align="center">{tr('manage.end')} · {tn('manage.items', cur.items.length)}</Text></View>
        ) : null}
      {selecting ? null : deletedLink}
    </View>
  )

  const banner = (!online || cur.offline) && cur.items.length ? (
    <View style={[styles.banner, { backgroundColor: c.surface, borderColor: c.border, marginHorizontal: t.layout.screenPadding }]}>
      <Icon name="offline" size={16} color={c.textSecondary} />
      <Text variant="footnote" tone="secondary" align="ui" style={styles.flex}>{tr('manage.offline')}</Text>
    </View>
  ) : null

  let body: React.ReactNode
  if (cur.status === 'error' && !cur.items.length) {
    body = <ErrorState error={cur.error} title={cur.rateLimited ? tr('manage.error.busy') : tr('manage.error')} onRetry={() => void cur.retry()} />
  } else if (cur.status === 'empty') {
    body = (
      <View style={styles.flex}>
        {filtered ? (
          <EmptyState title={tr('manage.empty.filtered')} actionLabel={tr('manage.filter.clear')} onAction={() => changeFilters(clearChips(curFilters))} />
        ) : (
          <EmptyState title={tr('manage.empty.title')} message={tr(empty[tab])} actionLabel={tr('manage.empty.action')} onAction={() => router.push('/' as never)} />
        )}
        {deletedLink}
      </View>
    )
  } else {
    body = (
      <FlashList
        key={tab}
        data={data}
        renderItem={renderItem}
        extraData={`${selecting}|${liveSelection.size}`}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        stickyHeaderIndices={stickyIndices}
        onEndReached={cur.loadMore}
        onEndReachedThreshold={0.8}
        ListHeaderComponent={banner}
        ListFooterComponent={footer}
        contentContainerStyle={{ paddingBottom: selecting ? space.lg : insets.bottom + space.xl }}
        refreshControl={<RefreshControl refreshing={cur.status === 'refreshing'} onRefresh={() => { void cur.refresh(); void loadSummary() }} tintColor={c.accent} colors={[c.accent]} />}
      />
    )
  }

  const below = (
    <View style={{ paddingHorizontal: t.layout.screenPadding }}>
      {selecting ? (
        <View style={styles.selectRow}>
          <Touchable onPress={exitSelect} feedback="dim" accessibilityRole="button" accessibilityLabel={tr('manage.cancel')} style={styles.selectBtn}>
            <Text variant="subhead" weight="700" color={c.link}>{tr('manage.cancel')}</Text>
          </Touchable>
          <Text variant="subhead" weight="700" align="center" style={styles.flex} accessibilityLiveRegion="polite">{tn('manage.selected', liveSelection.size)}</Text>
          <Touchable onPress={onSelectAll} feedback="dim" accessibilityRole="button" accessibilityLabel={allPicked ? tr('manage.selectNone') : tr('manage.selectAll')} style={styles.selectBtn}>
            <Text variant="subhead" weight="700" color={c.link}>{allPicked ? tr('manage.selectNone') : tr('manage.selectAll')}</Text>
          </Touchable>
        </View>
      ) : (
        <ManageFilterBar tab={tab} filters={curFilters} onChange={changeFilters} selecting={selecting} onSelect={() => { setSelection(noSelection); setSelecting(true) }} timeZone={timeZone} />
      )}
    </View>
  )

  const plan = confirm.payload ? confirmPlan(lang, confirm.payload.items[0]?.tab ?? tab, confirm.payload.items) : null
  const confirmTab = confirm.payload?.items[0]?.tab ?? tab

  return (
    <Screen background="plain">
      <Header
        back
        title={tr('manage.title')}
        border={false}
        below={(
          <View>
            <ManageTabs value={tab} onChange={changeTab} counts={summary?.counts ?? null} countCap={summary?.cap ?? 10_000} />
            {below}
          </View>
        )}
      />
      <GestureDetector gesture={swipe}>
        {/* While a new sort or filter loads, the previous rows stay, dimmed, until the first page arrives. */}
        <View style={[styles.flex, cur.status === 'loading' && cur.items.length ? styles.stale : null]}>{body}</View>
      </GestureDetector>
      {selecting ? (
        <ManageBulkBar tab={tab} count={liveSelection.size} onAct={() => askDelete(pick(liveSelection, cur.items))} />
      ) : null}

      <ActionSheet
        visible={menu.visible}
        onClose={menu.close}
        cancelLabel={tr('manage.cancel')}
        actions={menuActions(menu.payload)}
      />
      <ConfirmSheet
        visible={confirm.visible}
        onClose={confirm.close}
        title={plan?.title ?? ''}
        message={plan?.message}
        confirmLabel={plan?.confirmLabel ?? tr('manage.action.delete')}
        cancelLabel={tr('manage.cancel')}
        destructive={confirmTab !== 'likes'}
        initialFocus="cancel"
        onConfirm={() => { const items = confirm.payload?.items ?? []; confirm.close(); execute(items) }}
      />
      <EditCommentSheet
        visible={editVisible}
        onClose={() => setEditVisible(false)}
        comment={editing?.comment ? { id: editing.comment.id, body: editing.comment.text } : null}
        onSaved={(_id, text) => {
          if (!editing) return
          listsRef.current.comments.patch(editing.key, i => ({ ...i, editedAt: Date.now(), comment: i.comment ? { ...i.comment, text } : i.comment }))
          toast.ok(tr('manage.toast.commentSaved'))
        }}
        onGone={() => { if (editing) listsRef.current.comments.removeKeys(new Set([editing.key])); scheduleSummary(300) }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stale: { opacity: 0.5 },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 },
  selectBtn: { minHeight: 44, paddingHorizontal: space.xs, justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, marginVertical: space.sm, borderWidth: StyleSheet.hairlineWidth },
  footer: { paddingVertical: space.xl, alignItems: 'center', justifyContent: 'center', minHeight: MANAGE_ROW_MIN },
  footerRow: { flexDirection: 'row', gap: space.md },
  deleted: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, marginTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
})
