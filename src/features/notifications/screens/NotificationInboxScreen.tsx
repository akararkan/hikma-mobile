/* =========================================================
   Notifications inbox v2 (brief §6; contract §2).

   Filters All · Interactions · Followers · Shares · Your uploads (server-side), sections New · Today · This week · Earlier,
   aggregated rows (avatar stack + server text), inline Follow back / Accept / Decline on the END side, unread tint + dot,
   long-press sheet (Turn off this type · Mute this person · Report · Delete), a "New notifications" pill that never shifts the
   list, seen after 1 s on screen (the tab badge counts UNSEEN), read on open, offline cached rows.

   Older servers (404 / FEATURE_DISABLED) or EXPO_PUBLIC_NOTIF_V2=off → the previous inbox, unchanged.
   ========================================================= */
import React from 'react'
import { ActivityIndicator, RefreshControl, StyleSheet, View } from 'react-native'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { errorText, session } from '@/shared/api'
import { clientHrefOf } from '@/shared/push/clientHref.js'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { AppSheet, EmptyState, ErrorState, Header, ListRow, RowGroup, Screen, Text, toast } from '@/shared/ui'
import { reportHref } from '@/features/moderation/components/Moderation'
import { PushDeniedBanner } from '../components/PushPromptHost'
import { FilterChipRail } from '../components/FilterChipRail'
import { DateSectionHeader, NewItemsPill, NotificationSkeleton } from '../components/ListParts'
import { InboxRow } from '../components/InboxRow'
import { CATALOGUE, isGroupLocked, isKnownType, type InboxFilter } from '../lib/catalogue'
import { buildSections } from '../lib/inboxSections'
import { sectionRows, type InboxItem } from '../lib/inboxModel'
import { SeenTracker } from '../lib/seenTracker'
import { useInbox } from '../hooks/useInbox'
import { inbox } from '../services/inboxV2'
import LegacyNotificationsScreen from './NotificationsScreen'

const FILTERS: InboxFilter[] = ['all', 'interactions', 'followers', 'shares', 'uploads']
const FILTER_KEY: Record<InboxFilter, string> = {
  all: 'notif.inbox.filterAll', interactions: 'notif.inbox.filterInteractions', followers: 'notif.inbox.filterFollowers',
  shares: 'notif.inbox.filterShares', uploads: 'notif.inbox.filterUploads',
}
const SECTION_KEY = { new: 'notif.inbox.sectionNew', today: 'notif.inbox.sectionToday', week: 'notif.inbox.sectionWeek', earlier: 'notif.inbox.sectionEarlier' } as const

type ListItem = { kind: 'header'; key: string; title: string } | { kind: 'row'; key: string; item: InboxItem }
const SEEN_VIEWABILITY = { itemVisiblePercentThreshold: 50 } as const
const keyExtractor = (i: ListItem) => i.key
const getItemType = (i: ListItem) => i.kind

export const notifV2Enabled = (env: string | undefined = process.env.EXPO_PUBLIC_NOTIF_V2): boolean => String(env ?? '').toLowerCase() !== 'off'

export default function NotificationInboxScreen() {
  const [legacy, setLegacy] = React.useState(!notifV2Enabled())
  if (legacy) return <LegacyNotificationsScreen />
  return <InboxV2 onUnsupported={() => setLegacy(true)} />
}

function InboxV2({ onUnsupported }: { onUnsupported: () => void }) {
  const { t } = useTranslation()
  const router = useRouter()
  const [filter, setFilter] = React.useState<InboxFilter>('all')
  /* Remounting the list per filter gives each chip a fresh useInbox (offline cache as initial state, no setState in effects). */
  /* Held in an OBJECT: a bare function passed to setState would be called as an updater (and mark everything read on mount). */
  const [markAll, setMarkAll] = React.useState<{ run: () => Promise<void> } | null>(null)
  return (
    <Screen>
      <Header
        title={t('notif.inbox.title')}
        large
        actions={[
          { icon: 'at', onPress: () => router.push('/mentions' as never), label: t('notif.inbox.mentions') },
          ...(markAll ? [{ icon: 'checkCircle' as const, onPress: () => { void markAll.run().then(() => toast.ok(t('notif.inbox.markAllRead'))) }, label: t('notif.inbox.markAllRead') }] : []),
          { icon: 'settings', onPress: () => router.push('/settings/notifications/preferences' as never), label: t('notif.inbox.settings') },
        ]}
      />
      <PushDeniedBanner />
      <FilterChipRail
        options={FILTERS.map(f => ({ key: f, label: t(FILTER_KEY[f]) }))}
        value={filter}
        onChange={k => setFilter(k as InboxFilter)}
      />
      <InboxList key={filter} filter={filter} onUnsupported={onUnsupported} onMarkAll={setMarkAll} />
    </Screen>
  )
}

function InboxList({ filter, onUnsupported, onMarkAll }: { filter: InboxFilter; onUnsupported: () => void; onMarkAll: (v: { run: () => Promise<void> } | null) => void }) {
  const { t } = useTranslation()
  const th = useTheme()
  const router = useRouter()
  const inboxState = useInbox(filter)
  const { items, unsupported, readAll } = inboxState
  const listRef = React.useRef<FlashListRef<ListItem>>(null)
  const [now, setNow] = React.useState(() => Date.now())
  const [menu, setMenu] = React.useState<InboxItem | null>(null)

  React.useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id) }, [])
  React.useEffect(() => { if (unsupported) onUnsupported() }, [unsupported, onUnsupported])
  React.useEffect(() => { onMarkAll({ run: readAll }); return () => onMarkAll(null) }, [readAll, onMarkAll])

  /* Sections come from the rows' FETCH-time state, so reading one does not move it. */
  const data = React.useMemo<ListItem[]>(() => {
    const out: ListItem[] = []
    for (const s of buildSections(sectionRows(items), now, 'all')) {
      out.push({ kind: 'header', key: `h-${s.key}`, title: t(SECTION_KEY[s.key]) })
      for (const r of s.rows) out.push({ kind: 'row', key: r.item.id, item: r.item })
    }
    return out
  }, [items, now, t])

  /* SEEN after 1 s on screen — a pure tracker + one timer (seenTracker.ts); the tab badge counts unseen. */
  const tracker = React.useRef(new SeenTracker())
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const seenRef = React.useRef(inboxState.seen)
  React.useEffect(() => { seenRef.current = inboxState.seen }, [inboxState.seen])
  const flush = React.useCallback(() => {
    const run = () => {
      timer.current = null
      const due = tracker.current.due(Date.now())
      if (due.length) seenRef.current(due)
      const next = tracker.current.nextDueIn(Date.now())
      if (next !== null) timer.current = setTimeout(run, Math.max(50, next))
    }
    run()
  }, [])
  const onViewable = React.useCallback(({ viewableItems }: { viewableItems: { item: ListItem }[] }) => {
    tracker.current.setVisible(viewableItems.filter(v => v.item.kind === 'row').map(v => (v.item as { item: InboxItem }).item.id), Date.now())
    if (!timer.current) {
      const next = tracker.current.nextDueIn(Date.now())
      if (next !== null) timer.current = setTimeout(flush, Math.max(50, next))
    }
  }, [flush])
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const meId = session.getUser()?.id ?? null
  const open = React.useCallback((item: InboxItem) => {
    inboxState.read([item.id])
    void inbox.opened(item.id, 'INBOX')
    const href = clientHrefOf(item.route ?? undefined, { meId }) || clientHrefOf(item.deepLink ?? undefined, { meId })
    if (href) router.push(href as never)
  }, [inboxState, meId, router])
  const markRead = React.useCallback((item: InboxItem) => inboxState.read([item.id]), [inboxState])
  const del = React.useCallback(async (item: InboxItem) => {
    const ok = await inboxState.remove(item.id)
    if (ok) toast.ok(t('notif.inbox.toastDeleted')); else toast.error(t('notif.inbox.errorTitle'))
  }, [inboxState, t])
  const showMenu = React.useCallback((item: InboxItem) => setMenu(item), [])

  const renderItem = React.useCallback(({ item }: { item: ListItem }) => (
    item.kind === 'header'
      ? <DateSectionHeader title={item.title} />
      : <InboxRow item={item.item} now={now} onOpen={open} onLongPress={showMenu} onDelete={del} onMarkRead={markRead} />
  ), [now, open, showMenu, del, markRead])

  /* ---- long-press sheet ---- */
  const category = menu && isKnownType(menu.typeKey) ? CATALOGUE[menu.typeKey].group.toUpperCase() : null
  const locked = menu && isKnownType(menu.typeKey) ? isGroupLocked(CATALOGUE[menu.typeKey].group) : true
  const actor = menu?.actors[0] ?? null
  const act = async (fn: () => Promise<unknown>, okKey: string) => {
    setMenu(null)
    try { await fn(); toast.ok(t(okKey)) } catch (e) { toast.error(errorText(e)) }
  }

  const empty = inboxState.loading ? <NotificationSkeleton /> : inboxState.error ? (
    <ErrorState error={inboxState.error} onRetry={() => void inboxState.refresh()} />
  ) : (
    <EmptyState icon="bell" title={t('notif.inbox.emptyTitle')} message={t('notif.inbox.emptyBody')} actionLabel={t('notif.inbox.findPeople')} onAction={() => router.push('/search/people' as never)} />
  )

  return (
    <View style={styles.flex}>
      {inboxState.offline ? (
        <Text variant="footnote" tone="muted" align="center" style={styles.offline} accessibilityRole="alert">{t('notif.inbox.offline')}</Text>
      ) : null}
      <FlashList
        ref={listRef}
        data={data}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={SEEN_VIEWABILITY}
        ListEmptyComponent={empty}
        ListFooterComponent={inboxState.loadingMore ? <ActivityIndicator color={th.colors.accent} style={styles.more} /> : null}
        onEndReached={() => void inboxState.loadMore()}
        onEndReachedThreshold={0.6}
        refreshControl={<RefreshControl refreshing={inboxState.refreshing} onRefresh={() => void inboxState.refresh()} tintColor={th.colors.textMuted} colors={[th.colors.accent]} progressBackgroundColor={th.colors.surface} />}
      />
      {/* The pill only COUNTS arrivals; tapping it refreshes and scrolls up. The list itself is never touched. */}
      <NewItemsPill
        count={inboxState.pendingNew}
        top={space.sm}
        onPress={() => { void inboxState.refresh().then(() => listRef.current?.scrollToOffset({ offset: 0, animated: true })) }}
      />

      <AppSheet visible={menu !== null} onClose={() => setMenu(null)} title={t('notif.inbox.menuTitle')} detents={['fit']}>
        <RowGroup>
          {menu?.unread ? (
            <ListRow title={t('notif.inbox.markRead')} icon="checkCircle" iconTone="neutral" onPress={() => { const m = menu; setMenu(null); if (m) markRead(m) }} />
          ) : null}
          {category && !locked ? (
            <ListRow title={t('notif.inbox.turnOffType')} icon="bell" iconTone="neutral" onPress={() => void act(() => inbox.turnOffCategory(category), 'notif.inbox.toastTypeOff')} />
          ) : null}
          {actor?.id ? (
            <ListRow title={t('notif.inbox.mutePerson')} icon="mutedBell" iconTone="neutral" onPress={() => void act(() => inbox.muteActor(actor.id), 'notif.inbox.toastMuted')} />
          ) : null}
          {actor?.id ? (
            <ListRow
              title={t('notif.inbox.report')} icon="flag" iconTone="neutral"
              onPress={() => { setMenu(null); router.push(reportHref({ targetType: 'USER', targetId: actor.id, name: actor.name }) as never) }}
            />
          ) : null}
          <ListRow title={t('notif.inbox.delete')} icon="trash" iconTone="neutral" destructive onPress={() => { const m = menu; setMenu(null); if (m) void del(m) }} />
        </RowGroup>
      </AppSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  offline: { paddingVertical: space.sm },
  more: { padding: space.lg },
})

