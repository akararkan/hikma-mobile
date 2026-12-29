/* =========================================================
   Follow requests (backend docs/privacy/PRIVATE_ACCOUNTS.md §5).

   Two lists: people asking to follow a PRIVATE account
   (Approve / Decline, plus Approve all), and the requests I
   sent that are still waiting (Cancel). A decline is silent —
   the requester is never told — and the copy says so.

   An older server has no such endpoints (404): the screen says
   follow requests are not available rather than showing an
   empty list that implies "nobody asked".
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { useRouter } from 'expo-router'
import { api, errorText, isNotFound } from '@/shared/api'
import { usePaged } from '@/shared/hooks/usePaged'
import { useEvent } from '@/shared/hooks/useAsync'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  Avatar, Button, Chip, ChipRail, ConfirmSheet, EmptyState, ErrorState, Header, Icon, ListFooter,
  Screen, SkeletonRow, Text, toast, useSheetState,
} from '@/shared/ui'
import { applySocialStatus } from '@/features/profiles/components/useSocialStatus'
import { noteFollowRequestsChanged } from '@/features/profiles/components/followRequestsBadge'
import type { FollowRequestRow } from '@/features/profiles/types/gateway'

type Tab = 'incoming' | 'sent'
const keyOf = (r: FollowRequestRow) => r.userId

const Row = React.memo(function Row({
  item, tab, busy, onOpen, onApprove, onDecline, onCancel,
}: {
  item: FollowRequestRow
  tab: Tab
  busy: boolean
  onOpen: (r: FollowRequestRow) => void
  onApprove: (r: FollowRequestRow) => void
  onDecline: (r: FollowRequestRow) => void
  onCancel: (r: FollowRequestRow) => void
}) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: t.layout.screenPadding }}>
      <Avatar uri={item.avatarUrl} name={item.displayName} seed={item.userId} size="md" onPress={() => onOpen(item)} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Text variant="bodyStrong" align="ui" numberOfLines={1} style={{ flexShrink: 1 }}>{item.displayName || item.username}</Text>
          {item.verified ? <Icon name="verified" size={14} color={t.colors.accentInk} filled /> : null}
        </View>
        <Text variant="footnote" tone="muted" align="ui" numberOfLines={1}>
          {`⁦@${item.username}⁩`}{tab === 'incoming' && item.followState === 'FOLLOWS_YOU' ? ' · follows you' : ''}
        </Text>
      </View>
      {tab === 'incoming' ? (
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <Button label="Approve" variant="primary" size="sm" disabled={busy} onPress={() => onApprove(item)} />
          <Button label="Decline" variant="secondary" size="sm" disabled={busy} onPress={() => onDecline(item)} />
        </View>
      ) : (
        <Button label="Cancel" variant="secondary" size="sm" disabled={busy} onPress={() => onCancel(item)} />
      )}
    </View>
  )
})

export default function FollowRequestsScreen() {
  const router = useRouter()
  const [tab, setTab] = React.useState<Tab>('incoming')
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [approvingAll, setApprovingAll] = React.useState(false)
  const confirmAll = useSheetState()

  const list = usePaged<FollowRequestRow>(
    async ({ page, pageSize, signal }) => {
      const res = tab === 'incoming'
        ? await api.users.followRequests({ page, size: pageSize, signal })
        : await api.users.sentFollowRequests({ page, size: pageSize, signal })
      return { items: res.items, hasMore: !res.last, extra: { total: res.total } }
    },
    { mode: 'page', pageSize: 30, keyOf, deps: [tab] },
  )

  const done = (r: FollowRequestRow) => {
    list.remove(r.userId)
    noteFollowRequestsChanged()
  }

  const approve = async (r: FollowRequestRow) => {
    setBusyId(r.userId)
    try {
      await api.users.approveFollowRequest(r.userId)
      done(r)
      toast.ok(`@${r.username} can now see your posts`)
    } catch (e) {
      if (isNotFound(e)) done(r)
      else toast.error(errorText(e))
    } finally { setBusyId(null) }
  }

  const decline = async (r: FollowRequestRow) => {
    setBusyId(r.userId)
    try {
      await api.users.declineFollowRequest(r.userId)
      done(r)
    } catch (e) {
      if (isNotFound(e)) done(r)
      else toast.error(errorText(e))
    } finally { setBusyId(null) }
  }

  const cancel = async (r: FollowRequestRow) => {
    setBusyId(r.userId)
    try {
      await api.users.cancelFollowRequest(r.userId)
      applySocialStatus(r.userId, { isRequested: false, isFollowing: false, followState: 'NONE' })
      list.remove(r.userId)
    } catch (e) {
      toast.error(errorText(e))
    } finally { setBusyId(null) }
  }

  const approveAll = async () => {
    setApprovingAll(true)
    try {
      const res = await api.users.approveAllFollowRequests()
      confirmAll.close()
      noteFollowRequestsChanged()
      toast.ok(`${res?.approved ?? 0} approved`)
      void list.reload()
    } catch (e) {
      toast.error(errorText(e))
    } finally { setApprovingAll(false) }
  }

  const onOpen = useEvent((r: FollowRequestRow) => router.push(`/user/${r.userId}`))
  const onApprove = useEvent((r: FollowRequestRow) => { void approve(r) })
  const onDecline = useEvent((r: FollowRequestRow) => { void decline(r) })
  const onCancel = useEvent((r: FollowRequestRow) => { void cancel(r) })
  const renderItem = React.useCallback(({ item }: { item: FollowRequestRow }) => (
    <Row item={item} tab={tab} busy={busyId === item.userId || approvingAll} onOpen={onOpen} onApprove={onApprove} onDecline={onDecline} onCancel={onCancel} />
  ), [tab, busyId, approvingAll, onOpen, onApprove, onDecline, onCancel])

  const unavailable = !!list.error && isNotFound(list.error) && !list.items.length

  return (
    <Screen>
      <Header
        back
        title="Follow requests"
        actions={tab === 'incoming' && list.items.length > 1
          ? [{ icon: 'check', label: 'Approve all', onPress: () => confirmAll.open(), tone: 'accent' }]
          : undefined}
        below={
          <ChipRail style={{ paddingVertical: space.xs }}>
            <Chip label="Requests" selected={tab === 'incoming'} onPress={() => setTab('incoming')} size="sm" />
            <Chip label="Sent" selected={tab === 'sent'} onPress={() => setTab('sent')} size="sm" />
          </ChipRail>
        }
      />

      {list.loading ? (
        <View>{Array.from({ length: 6 }, (_, i) => <SkeletonRow key={i} />)}</View>
      ) : unavailable ? (
        <EmptyState icon="lock" title="Not available yet" message="Follow requests arrive with private accounts, which this server doesn't support yet." />
      ) : list.error && !list.items.length ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : (
        <FlashList
          data={list.items}
          keyExtractor={keyOf}
          extraData={`${busyId}|${approvingAll}|${tab}`}
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.6}
          refreshing={list.refreshing}
          onRefresh={list.refresh}
          ListEmptyComponent={
            <EmptyState
              icon="people"
              title={tab === 'incoming' ? 'No requests' : 'Nothing pending'}
              message={tab === 'incoming'
                ? 'When your account is private, people who ask to follow you appear here. Declining is silent — they are never told.'
                : 'Requests you send to private accounts wait here until they answer.'}
            />
          }
          ListFooterComponent={list.items.length ? <ListFooter loading={list.loadingMore} error={list.error} onRetry={list.loadMore} done={list.done} doneLabel="" /> : null}
          renderItem={renderItem}
        />
      )}

      <ConfirmSheet
        visible={confirmAll.visible}
        onClose={confirmAll.close}
        title="Approve every request?"
        message="Everyone waiting becomes a follower and can see your posts, reels and stories."
        confirmLabel="Approve all"
        icon="personAdd"
        loading={approvingAll}
        onConfirm={() => { void approveAll() }}
      />
    </Screen>
  )
}
