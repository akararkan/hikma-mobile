/* =========================================================
   Group events and meeting points (backend CHAT_GROUPS.md §11).

   EVENT: title, time (≤ 365 days ahead), optional end, place
   and reminder; answers GOING / MAYBE / NOT_GOING.
   MEETING_POINT: a place people CONFIRM (or say NOT_GOING); no
   time, no reminder.

   Who may create: anyone allowed to create polls (and to send
   media when a place is attached) — the server decides and
   answers 403 otherwise. Organizer or admin edits (with the
   `version` read: 409 EVENT_VERSION_CONFLICT) and cancels.
   Coordinates are members-only personal data: shown here, never
   logged. Realtime `group.event` keeps the list current.
   ========================================================= */
import React from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, codeOf } from '@/shared/api'
import * as Linking from '@/shared/device/linking'
import * as Location from '@/shared/device/location'
import { useAsync } from '@/shared/hooks/useAsync'
import { useChatEvents } from '@/shared/realtime/RealtimeContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  Button, Chip, ConfirmSheet, EmptyState, Field, Header, Icon, Screen, ScreenScroll, SegmentedControl, Sheet,
  Text, toast, useSheetState,
} from '@/shared/ui'
import { chatError } from '@/features/messaging/services/chatErrors'
import { ChatErrorState, MessageCardSkeleton } from '@/features/messaging/components/states'
import { DateTimeField, whenLabel } from '@/features/messaging/components/DateTimeField'
import { formatCoords, mapsUrl } from '@/features/messaging/lib/liveLocation'
import type { EventInput, EventPlace, EventView, RsvpResponse } from '@/features/messaging/types/chatPlus'
import { answersFor, countsLine } from '@/features/messaging/lib/groupEvents'

const REMINDERS = [0, 10, 30, 60, 1440] as const
/** The default start: the top of the hour after next (an event needs a future start). */
const nextFullHour = () => new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 3_600_000)
const reminderLabel = (m: number) => (m === 0 ? 'None' : m < 60 ? `${m} min` : m === 60 ? '1 hour' : '1 day')

export default function ChatIdEventsScreen() {
  const insets = useSafeAreaInsets()
  const { id } = useLocalSearchParams<{ id: string }>()
  const convId = String(id)
  const [past, setPast] = React.useState(false)
  const list = useAsync<EventView[]>(() => api.chatPlus.events.list(convId, { past }), { deps: [convId, past] })
  const editor = useSheetState<EventView | null>()
  const confirmCancel = useSheetState<EventView>()

  useFocusEffect(React.useCallback(() => { void list.reload() }, [convId, past]))   // eslint-disable-line react-hooks/exhaustive-deps
  /* The broadcast copy carries no `myResponse`/`canEdit`, so a frame means "re-read", not "merge". */
  useChatEvents((e: any) => {
    if (e?.type === 'group.event' && String(e.conversationId) === convId) void list.reload()
  })

  const replace = (next: EventView) => list.setData(prev => (prev ?? []).map(x => (x.id === next.id ? next : x)))

  const answer = async (ev: EventView, response: RsvpResponse) => {
    const value: RsvpResponse = ev.myResponse === response ? 'NONE' : response
    try { replace(await api.chatPlus.events.rsvp(convId, ev.id, value)) }
    catch (e) {
      const code = codeOf(e)
      toast.error(code === 'EVENT_ENDED' ? 'This event has ended.' : code === 'EVENT_CANCELLED' ? 'This event was cancelled.' : chatError(e, 'Could not save your answer'))
      void list.reload()
    }
  }

  const cancelEvent = async (ev: EventView) => {
    try { await api.chatPlus.events.cancel(convId, ev.id); toast.ok('Cancelled'); void list.reload() }
    catch (e) { toast.error(chatError(e, 'Could not cancel')) }
  }

  return (
    <Screen background="sunken">
      <Header
        back
        title="Events"
        actions={[{ icon: 'add', label: 'New event', tone: 'accent', onPress: () => editor.open(null) }]}
      />
      <View style={styles.segment}>
        <SegmentedControl
          options={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Past & cancelled' }]}
          value={past ? 'past' : 'upcoming'}
          onChange={(v: string) => setPast(v === 'past')}
        />
      </View>

      {list.loading && !list.data ? (
        <MessageCardSkeleton count={2} />
      ) : list.error ? (
        <ChatErrorState error={list.error} title="Could not load events" onRetry={list.reload} />
      ) : !(list.data || []).length ? (
        <EmptyState
          icon="calendar"
          title={past ? 'Nothing here yet' : 'No upcoming events'}
          message="Plan a meeting or set a meeting point the group can confirm."
          actionLabel="New event"
          onAction={() => editor.open(null)}
        />
      ) : (
        <ScreenScroll contentContainerStyle={{ padding: space.md, paddingBottom: insets.bottom + 24, gap: space.sm2 }}>
          {(list.data || []).map(ev => (
            <EventCard
              key={ev.id}
              ev={ev}
              onAnswer={r => { void answer(ev, r) }}
              onEdit={() => editor.open(ev)}
              onCancel={() => confirmCancel.open(ev)}
            />
          ))}
        </ScreenScroll>
      )}

      <EventEditor
        visible={editor.visible}
        convId={convId}
        initial={editor.payload ?? null}
        onClose={editor.close}
        onSaved={() => { editor.close(); void list.reload() }}
      />

      <ConfirmSheet
        visible={confirmCancel.visible}
        onClose={confirmCancel.close}
        title="Cancel this event?"
        message="Everyone in the group sees it as cancelled."
        confirmLabel="Cancel event"
        cancelLabel="Keep"
        destructive
        onConfirm={() => { const ev = confirmCancel.payload; confirmCancel.close(); if (ev) void cancelEvent(ev) }}
      />
    </Screen>
  )
}

function EventCard({ ev, onAnswer, onEdit, onCancel }: { ev: EventView; onAnswer: (r: RsvpResponse) => void; onEdit: () => void; onCancel: () => void }) {
  const c = useTheme().colors
  const closed = ev.cancelled || ev.ended
  const place = ev.place
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.borderFaint }]}>
      <View style={styles.cardTop}>
        <Icon name={ev.kind === 'MEETING_POINT' ? 'location' : 'calendar'} size={18} color={c.accentInk} />
        <Text variant="headline" align="auto" style={styles.flex} numberOfLines={2}>{ev.title}</Text>
        {ev.cancelled ? <Chip label="Cancelled" size="sm" tone="danger" /> : ev.ended ? <Chip label="Ended" size="sm" tone="neutral" /> : null}
      </View>
      {ev.kind === 'EVENT' && ev.startsAt ? (
        <Text variant="subhead" tone="muted" align="ui">
          {whenLabel(new Date(ev.startsAt))}{ev.endsAt ? ` – ${new Date(ev.endsAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}
        </Text>
      ) : null}
      {ev.description ? <Text variant="callout" align="auto">{ev.description}</Text> : null}
      {place ? (
        <Button
          label={place.name || formatCoords(place.latitude, place.longitude)}
          icon="location"
          variant="secondary"
          size="sm"
          onPress={() => { void Linking.openURL(mapsUrl(place.latitude, place.longitude, place.name || undefined, Platform.OS)) }}
        />
      ) : null}
      <Text variant="footnote" tone="muted" align="ui">{countsLine(ev)}</Text>
      {!closed ? (
        <View style={styles.answers}>
          {answersFor(ev.kind).map(a => (
            <Button
              key={a.value}
              label={a.label}
              size="sm"
              variant={ev.myResponse === a.value ? 'primary' : 'secondary'}
              onPress={() => onAnswer(a.value)}
            />
          ))}
        </View>
      ) : null}
      {ev.canEdit && !closed ? (
        <View style={styles.answers}>
          <Button label="Edit" icon="edit" size="sm" variant="ghost" onPress={onEdit} />
          <Button label="Cancel event" icon="close" size="sm" variant="ghost" onPress={onCancel} />
        </View>
      ) : null}
    </View>
  )
}

function EventEditor({ visible, convId, initial, onClose, onSaved }: {
  visible: boolean
  convId: string
  initial: EventView | null
  onClose: () => void
  onSaved: () => void
}) {
  const [kind, setKind] = React.useState<EventView['kind']>('EVENT')
  const [title, setTitle] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [startsAt, setStartsAt] = React.useState<Date>(() => new Date())
  const [hasEnd, setHasEnd] = React.useState(false)
  const [endsAt, setEndsAt] = React.useState<Date>(() => new Date())
  const [place, setPlace] = React.useState<EventPlace | null>(null)
  const [placeName, setPlaceName] = React.useState('')
  const [remind, setRemind] = React.useState<number>(30)
  const [busy, setBusy] = React.useState(false)
  const [locating, setLocating] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  /* Every open starts from the event being edited (or blank) — derived-state reset during render. */
  const [seen, setSeen] = React.useState<{ visible: boolean; initial: EventView | null }>({ visible: false, initial: null })
  if (seen.visible !== visible || seen.initial !== initial) {
    setSeen({ visible, initial })
    if (visible) {
      const hour = nextFullHour()
      setKind(initial?.kind ?? 'EVENT')
      setTitle(initial?.title ?? '')
      setDescription(initial?.description ?? '')
      setStartsAt(initial?.startsAt ? new Date(initial.startsAt) : hour)
      setHasEnd(!!initial?.endsAt)
      setEndsAt(initial?.endsAt ? new Date(initial.endsAt) : new Date(hour.getTime() + 3_600_000))
      setPlace(initial?.place ?? null)
      setPlaceName(initial?.place?.name ?? '')
      setRemind(initial?.remindMinutesBefore ?? 30)
      setError(null)
    }
  }

  const pickMyLocation = async () => {
    setLocating(true)
    try {
      const p = await Location.requestForegroundPermissionsAsync()
      if (!p.granted) { toast.warn('Location permission is off. You can still type the place name.'); return }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      setPlace({ latitude: loc.coords.latitude, longitude: loc.coords.longitude, approximate: false })
    } catch { toast.warn('Your position could not be read.') }
    finally { setLocating(false) }
  }

  const findPlace = async () => {
    const q = placeName.trim()
    if (!q) return
    setLocating(true)
    try {
      const hits = await Location.geocodeAsync(q)
      const h = hits[0]
      if (!h) { toast.warn('No place found with that name.'); return }
      setPlace({ latitude: h.latitude, longitude: h.longitude, name: q, approximate: false })
    } catch { toast.warn('Place search is not available right now.') }
    finally { setLocating(false) }
  }

  const titleOk = title.trim().length >= 1 && title.trim().length <= 120
  const needsPlace = kind === 'MEETING_POINT'
  const canSave = titleOk && (!needsPlace || !!place) && !busy

  const save = async () => {
    if (!canSave) return
    setBusy(true); setError(null)
    const body: EventInput = {
      kind,
      title: title.trim(),
      description: description.trim() || null,
      startsAt: kind === 'EVENT' ? startsAt.toISOString() : null,
      endsAt: kind === 'EVENT' && hasEnd ? endsAt.toISOString() : null,
      place: place ? { ...place, name: placeName.trim() || place.name || null } : null,
      remindMinutesBefore: kind === 'EVENT' ? remind : 0,
    }
    try {
      if (initial) await api.chatPlus.events.update(convId, initial.id, { ...body, version: initial.version })
      else await api.chatPlus.events.create(convId, body)
      toast.ok(initial ? 'Event updated' : 'Event created')
      onSaved()
    } catch (e) {
      const code = codeOf(e)
      setError(code === 'EVENT_VERSION_CONFLICT' ? 'Someone changed this event just now. Close and open it again.'
        : code === 'EVENT_LIMIT' ? 'This group already has 20 upcoming events.'
        : chatError(e, 'Could not save the event'))
    } finally { setBusy(false) }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={initial ? 'Edit event' : 'New event'} maxHeightRatio={0.92}>
      <View style={styles.sheet}>
        {!initial ? (
          <SegmentedControl
            options={[{ value: 'EVENT', label: 'Event' }, { value: 'MEETING_POINT', label: 'Meeting point' }]}
            value={kind}
            onChange={(v: string) => setKind(v as EventView['kind'])}
          />
        ) : null}
        <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} />
        <Field label="Details (optional)" value={description} onChangeText={setDescription} multiline maxLength={1000} />
        {kind === 'EVENT' ? (
          <>
            <DateTimeField
              label="Starts"
              value={startsAt}
              onChange={setStartsAt}
              minimumDate={new Date()}
              // eslint-disable-next-line react-hooks/purity -- the server's 365-day horizon, counted from now
              maximumDate={new Date(Date.now() + 365 * 86_400_000)}
            />
            {hasEnd ? (
              <DateTimeField label="Ends" value={endsAt} onChange={setEndsAt} minimumDate={startsAt} />
            ) : null}
            <Button label={hasEnd ? 'Remove end time' : 'Add end time'} variant="ghost" size="sm" onPress={() => setHasEnd(v => !v)} />
            <Text variant="footnote" tone="muted" align="ui">Reminder</Text>
            <View style={styles.answers}>
              {REMINDERS.map(m => (
                <Button key={m} label={reminderLabel(m)} size="sm" variant={remind === m ? 'primary' : 'secondary'} onPress={() => setRemind(m)} />
              ))}
            </View>
          </>
        ) : null}
        <Field
          label={needsPlace ? 'Place' : 'Place (optional)'}
          value={placeName}
          onChangeText={setPlaceName}
          placeholder="Name of the place"
          onSubmitEditing={() => { void findPlace() }}
        />
        <View style={styles.answers}>
          <Button label="Find this place" icon="search" size="sm" variant="secondary" onPress={() => { void findPlace() }} disabled={!placeName.trim() || locating} />
          <Button label="Use my location" icon="location" size="sm" variant="secondary" onPress={() => { void pickMyLocation() }} loading={locating} />
          {place ? <Button label="Clear place" size="sm" variant="ghost" onPress={() => setPlace(null)} /> : null}
        </View>
        {place ? (
          <Text variant="footnote" tone="muted" align="ui">{`📍 ${formatCoords(place.latitude, place.longitude)} — only group members can see it.`}</Text>
        ) : null}
        {error ? <Text variant="footnote" tone="danger" align="ui">{error}</Text> : null}
        <Button label={initial ? 'Save' : 'Create'} onPress={() => { void save() }} loading={busy} disabled={!canSave} size="lg" block />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  segment: { paddingHorizontal: space.md, paddingTop: space.sm },
  card: {
    gap: space.xs2, borderWidth: StyleSheet.hairlineWidth, padding: space.md,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs2 },
  sheet: { padding: space.lg, gap: space.md },
})
