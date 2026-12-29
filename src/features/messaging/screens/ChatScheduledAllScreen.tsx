/* =========================================================
   Scheduled messages across every chat (backend
   CHAT_MEDIA_LOCATION.md §15.6: GET /api/v1/chat/scheduled —
   all of my still-pending rows, soonest first).

   Each row can be opened in its chat, moved to another time
   (the server has no edit: cancel + schedule again with a FRESH
   nonce and the same text, media and reply target), or
   cancelled. Limits: up to 365 days ahead (400
   SCHEDULED_TOO_FAR) and 100 pending (400 SCHEDULED_LIMIT).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, isNotFound } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  ActionSheet, Button, ConfirmSheet, EmptyState, Header, NumericText, Screen, Sheet, Text,
  Touchable, toast, useSheetState,
} from '@/shared/ui'
import { scheduledFrom } from '@/features/messaging/services/chat.js'
import { chatError } from '@/features/messaging/services/chatErrors'
import { useChatActions } from '@/features/messaging/hooks/ChatContext'
import { clockTime, longDayLabel, snippetOf, weekdayShort } from '@/features/messaging/components/format'
import { ChatErrorState, MessageCardSkeleton } from '@/features/messaging/components/states'
import { DateTimeField, whenLabel } from '@/features/messaging/components/DateTimeField'

type Row =
  | { kind: 'header'; key: string; label: string }
  | { kind: 'item'; key: string; row: any }

const keyExtractor = (item: Row) => item.key
const getItemType = (item: Row) => item.kind

/** Media refs as the send/schedule body expects them (the keys were uploaded when the row was scheduled). */
const mediaRefs = (media: any[] | undefined) => (media?.length
  ? media.map((m: any) => ({
    kind: m.kind, storageKey: m.storageKey, thumbnailKey: m.thumbnailKey ?? undefined, mime: m.mime || undefined,
    bytes: m.bytes || undefined, width: m.width ?? undefined, height: m.height ?? undefined,
    durationMs: m.durationMs ?? undefined, waveform: m.waveform || undefined, fileName: m.fileName || undefined,
    altText: m.altText || undefined, attachmentId: m.attachmentId || undefined,
  }))
  : undefined)

export default function ChatScheduledAllScreen() {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { getConvo } = useChatActions()

  const list = useAsync<any[]>(async () => ((await api.chatPlus.extras.scheduled()) || []).map(scheduledFrom).filter(Boolean), { deps: [] })
  const menu = useSheetState<any>()
  const confirmCancel = useSheetState<any>()
  const move = useSheetState<any>()

  useFocusEffect(React.useCallback(() => { void list.reload() }, []))   // eslint-disable-line react-hooks/exhaustive-deps

  const rows = React.useMemo<Row[]>(() => {
    const out: Row[] = []
    let lastDay = ''
    for (const r of list.data || []) {
      const label = longDayLabel(r.scheduledAt)
      if (label !== lastDay) { lastDay = label; out.push({ kind: 'header', key: `h-${label}`, label }) }
      out.push({ kind: 'item', key: String(r.id), row: r })
    }
    return out
  }, [list.data])

  const cancel = React.useCallback(async (row: any) => {
    list.setData(prev => (prev ?? []).filter(r => String(r.id) !== String(row.id)))
    try { await api.chat.scheduled.cancel(row.id) }
    catch (e) {
      if (!isNotFound(e)) { void list.reload(); toast.error(chatError(e, 'Could not cancel this message')) }
    }
  }, [list])

  const renderRow = React.useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'header') {
      return <View style={styles.header}><Text variant="micro" tone="muted" align="ui">{item.label}</Text></View>
    }
    const r = item.row
    const convo = getConvo(String(r.conversationId))
    return (
      <Touchable
        onPress={() => menu.open(r)}
        feedback="dim"
        accessibilityLabel={`Scheduled for ${whenLabel(new Date(r.scheduledAt))}${convo ? ` in ${convo.displayTitle}` : ''}`}
        style={[styles.card, { backgroundColor: c.surface, borderColor: c.borderFaint }]}
      >
        <View style={styles.when}>
          <Text variant="micro" tone="muted" align="center">{weekdayShort(r.scheduledAt)}</Text>
          <NumericText variant="subhead" weight="700" align="center">{clockTime(r.scheduledAt)}</NumericText>
        </View>
        <View style={[styles.rule, { backgroundColor: c.separator }]} />
        <View style={styles.body}>
          <Text variant="footnote" weight="600" tone="accent" numberOfLines={1} align="auto">
            {convo?.displayTitle || 'Chat'}
          </Text>
          <Text variant="callout" align="auto" numberOfLines={2}>
            {r.body || snippetOf(r) || (r.media?.length ? `📎 ${r.media.length} attachments` : '')}
          </Text>
        </View>
      </Touchable>
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `menu.open` is the stable piece of the sheet state
  }, [c.surface, c.borderFaint, c.separator, getConvo, menu.open])

  return (
    <Screen background="sunken">
      <Header back title="Scheduled messages" />

      {list.loading && !list.data ? (
        <MessageCardSkeleton count={3} />
      ) : list.error ? (
        <ChatErrorState error={list.error} title="Could not load scheduled messages" onRetry={list.reload} />
      ) : (
        <FlashList
          data={rows}
          keyExtractor={keyExtractor}
          getItemType={getItemType}
          renderItem={renderRow}
          contentContainerStyle={{ padding: space.md, paddingBottom: insets.bottom + 24 }}
          ListHeaderComponent={
            <Text variant="footnote" tone="muted" align="ui" style={styles.intro}>
              Every chat, soonest first. Permission is checked again at send time.
            </Text>
          }
          ListEmptyComponent={
            <EmptyState icon="calendar" title="No scheduled messages" message="Hold the send button in a chat to schedule one." />
          }
        />
      )}

      <ActionSheet
        visible={menu.visible}
        onClose={menu.close}
        actions={[
          { label: 'Open chat', icon: 'chat', onPress: () => { if (menu.payload) router.push(`/chat/${menu.payload.conversationId}`) } },
          { label: 'Change time', icon: 'clock', onPress: () => { if (menu.payload) move.open(menu.payload) } },
          { label: 'Cancel', icon: 'close', destructive: true, onPress: () => { if (menu.payload) confirmCancel.open(menu.payload) } },
        ]}
      />

      <ConfirmSheet
        visible={confirmCancel.visible}
        onClose={confirmCancel.close}
        title="Cancel this scheduled message?"
        message="It will not be sent."
        confirmLabel="Cancel it"
        cancelLabel="Keep"
        destructive
        onConfirm={() => { const row = confirmCancel.payload; confirmCancel.close(); if (row) void cancel(row) }}
      />

      <MoveSheet
        row={move.visible ? move.payload : null}
        onClose={move.close}
        onMoved={() => { move.close(); void list.reload() }}
      />
    </Screen>
  )
}

function MoveSheet({ row, onClose, onMoved }: { row: any | null; onClose: () => void; onMoved: () => void }) {
  const [when, setWhen] = React.useState<Date>(() => new Date())
  const [busy, setBusy] = React.useState(false)
  const [seen, setSeen] = React.useState<any>(null)
  /* Each open starts from the row's own time (derived-state reset during render, not in an effect). */
  if (row && seen !== row) { setSeen(row); setWhen(new Date(row.scheduledAt)) }

  const submit = async () => {
    if (!row || busy) return
    setBusy(true)
    try {
      /* Schedule the new one FIRST: if it is refused (limit, horizon) the original stays queued. */
      await api.chat.scheduled.create(row.conversationId, {
        scheduledAt: when.toISOString(),
        clientNonce: api.chat.newNonce(),
        type: row.type || 'TEXT',
        body: row.body || undefined,
        replyToId: row.replyToId ?? undefined,
        media: mediaRefs(row.media),
      } as any)
      await api.chat.scheduled.cancel(row.id).catch((e: any) => { if (!isNotFound(e)) throw e })
      toast.ok('Time changed')
      onMoved()
    } catch (e) {
      toast.error(chatError(e, 'Could not change the time'))
    } finally { setBusy(false) }
  }

  return (
    <Sheet visible={!!row} onClose={onClose} title="Change time" maxHeightRatio={0.6}>
      <View style={styles.sheet}>
        <DateTimeField
          label="Send at"
          value={when}
          onChange={setWhen}
          // eslint-disable-next-line react-hooks/purity -- the earliest allowed time is "a minute from now" at render
          minimumDate={new Date(Date.now() + 60_000)}
          // eslint-disable-next-line react-hooks/purity -- the server's 365-day horizon, counted from now
          maximumDate={new Date(Date.now() + 365 * 86_400_000)}
        />
        <Text variant="footnote" tone="muted" align="ui">Sends {whenLabel(when)}.</Text>
        <Button label="Save" onPress={() => { void submit() }} loading={busy} disabled={busy} size="lg" block />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: space.xs, paddingBottom: space.md },
  header: { paddingHorizontal: space.xs, paddingTop: space.sm2, paddingBottom: space.xs2 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    borderWidth: StyleSheet.hairlineWidth, padding: space.md, marginBottom: space.sm2,
  },
  when: { width: 52, alignItems: 'center' },
  rule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  body: { flex: 1, gap: 2 },
  sheet: { padding: space.lg, gap: space.md },
})
