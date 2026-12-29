/* =========================================================
   Group settings and permissions (v2).

   One screen over GET/PATCH /conversations/{id}/group/settings.
   The PATCH is MERGED server-side, so every control sends only
   the one key it changes — an old client can never reset a knob
   it does not know about, and neither can this one.

   What each control means (docs/chat/CHAT_GROUPS.md §3):
     · "who can" rows are All members | Only admins. Announcement
       mode is Send messages = Only admins (members can still react)
     · slow mode: 10 s / 30 s / 1 min / 5 min — admins are exempt
     · newcomers: no links or media for their first N minutes
     · history for new members: Off / last 50 / all (default Off)

   The server enforces all of it; the screen greys controls out
   from `myPermissions` so nobody is offered a lever that 403s.
   No Save button: each control writes immediately with an
   optimistic flip and a rollback.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { api, codeOf, errorText } from '@/shared/api'
import { chatError } from '@/features/messaging/services/chatErrors'
import { useAsync } from '@/shared/hooks/useAsync'
import {
  Callout, Chip, ConfirmSheet, GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, SegmentedControl, SkeletonList, Spinner, Text, toast, useSheetState,
} from '@/shared/ui'
import { ChatErrorState } from '@/features/messaging/components/states'
import { space } from '@/shared/theme/tokens'
import type { GroupSettingsBlock, GroupSettingsView, Scope } from '@/features/messaging/types/chatPlus'

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'ALL_MEMBERS', label: 'Everyone' },
  { value: 'ADMINS_ONLY', label: 'Admins' },
]

const ROWS: { key: keyof GroupSettingsBlock; title: string; hint: string; legacy?: 'sendMode' }[] = [
  { key: 'sendMode', title: 'Send messages', hint: 'Admins only turns this group into an announcement channel — members can still react.' },
  { key: 'whoCanSendMedia', title: 'Send photos, videos, voice and files', hint: 'Includes locations.' },
  { key: 'whoCanSendLinks', title: 'Send links', hint: '' },
  { key: 'whoCanCreatePolls', title: 'Create polls', hint: '' },
  { key: 'whoCanAddMembers', title: 'Add members', hint: 'People’s own “who can add me” choice still applies.' },
  { key: 'whoCanEditInfo', title: 'Edit group info', hint: 'Name, photo and description.' },
  { key: 'whoCanPin', title: 'Pin messages', hint: 'Up to 3 at a time.' },
  { key: 'whoCanShareInvite', title: 'Create invite links', hint: 'Admins can always reset or revoke links.' },
]

const SLOW_LABEL = (s: number) => (s === 0 ? 'Off' : s < 60 ? `${s} s` : `${s / 60} min`)
const NEWCOMER = [
  { value: 0, label: 'Off' }, { value: 10, label: '10 min' }, { value: 60, label: '1 hour' }, { value: 1440, label: '24 hours' },
]
const HISTORY = [
  { value: 'OFF', label: 'Hidden' }, { value: 'LAST_50', label: 'Last 50' }, { value: 'ALL', label: 'All' },
]
const DISAPPEARING = (s: number) =>
  s === 0 ? 'Off' : s === 86400 ? '24 hours' : s === 604800 ? '7 days' : s === 7776000 ? '90 days' : `${Math.round(s / 3600)} h`

export default function PermissionsScreen() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const convId = String(id)

  const q = useAsync<GroupSettingsView>(() => api.chatPlus.groups.settings(convId), { deps: [convId] })
  const confirmAnnounce = useSheetState()
  const [busy, setBusy] = React.useState<string | null>(null)
  const [denied, setDenied] = React.useState<string | null>(null)

  const view = q.data
  const settings = view?.settings
  const editable = !!view?.myPermissions.changeSettings && !denied

  /* Only the changed key goes out (the server merges). Optimistic, with a rollback on any refusal. */
  const write = React.useCallback(async (key: string, value: any) => {
    if (!view) return
    const before = view
    setBusy(key)
    q.setData((prev: GroupSettingsView | null) => (prev ? { ...prev, settings: { ...prev.settings, [key]: value, ...(key === 'sendMode' ? { announcementMode: value === 'ADMINS_ONLY' } : {}) } } : prev))
    try {
      await api.chatPlus.groups.updateSettings(convId, { [key]: value } as any)
    } catch (e: any) {
      q.setData(before)
      if (codeOf(e) === 'ADMINS_ONLY') setDenied(errorText(e, 'You cannot change this group’s settings.'))
      else toast.error(chatError(e, 'Could not change that setting'))
    } finally { setBusy(null) }
  }, [view, convId, q])

  if (q.loading && !view) {
    return <Screen background="sunken"><Header back title="Group settings" /><SkeletonList count={8} /></Screen>
  }
  if (!view || !settings) {
    return (
      <Screen background="sunken">
        <Header back title="Group settings" />
        <ChatErrorState error={q.error} title="Could not load these settings" onRetry={q.reload} />
      </Screen>
    )
  }

  const scopeOf = (key: keyof GroupSettingsBlock): Scope =>
    ((key === 'sendMode' ? (settings.sendMode ?? (settings.announcementMode ? 'ADMINS_ONLY' : 'ALL_MEMBERS')) : settings[key]) as Scope) || 'ALL_MEMBERS'

  return (
    <Screen background="sunken">
      <Header back title="Group settings" />
      <ScreenScroll>
        <Text variant="footnote" tone="muted" align="ui" style={styles.intro}>
          These apply to everyone in the group. The owner and admins are always exempt from send limits.
        </Text>
        {denied ? <View style={styles.pad}><Callout tone="danger">{denied}</Callout></View> : null}

        {view.pendingJoinRequests > 0 ? (
          <RowGroup inset={16}>
            <ListRow
              title="Join requests"
              icon="personAdd"
              iconTone="accent"
              accessory={{ kind: 'value', text: String(view.pendingJoinRequests) }}
              onPress={() => router.push(`/chat/${convId}/requests`)}
            />
          </RowGroup>
        ) : null}

        <GroupLabel>Who can…</GroupLabel>
        <RowGroup inset={16}>
          {ROWS.map(row => (
            <View key={row.key} style={[styles.row, !editable ? styles.dim : null]}>
              <View style={styles.rowText}>
                <Text variant="body" align="ui">{row.title}</Text>
                {row.hint ? <Text variant="footnote" tone="muted" align="ui">{row.hint}</Text> : null}
              </View>
              {busy === row.key ? <Spinner /> : null}
              <SegmentedControl
                options={SCOPES}
                value={scopeOf(row.key)}
                onChange={value => {
                  if (!editable) return
                  if (row.key === 'sendMode' && value === 'ADMINS_ONLY') confirmAnnounce.open()
                  else void write(row.key, value)
                }}
                style={styles.segment}
              />
            </View>
          ))}
        </RowGroup>

        <GroupLabel>Joining</GroupLabel>
        <RowGroup inset={16}>
          <ListRow
            title="Approve new members"
            subtitle="People who join with a link wait for an admin to approve them."
            disabled={!editable}
            accessory={{
              kind: 'switch', value: !!settings.requireJoinApproval, disabled: !editable || busy === 'requireJoinApproval',
              onValueChange: next => { void write('requireJoinApproval', next) },
            }}
          />
          <ListRow
            title="Admins can add new admins"
            disabled={!editable}
            accessory={{
              kind: 'switch', value: !!settings.adminsCanPromote, disabled: !editable || busy === 'adminsCanPromote',
              onValueChange: next => { void write('adminsCanPromote', next) },
            }}
          />
        </RowGroup>

        <GroupLabel>Spam control</GroupLabel>
        <RowGroup inset={16}>
          <View style={[styles.row, !editable ? styles.dim : null]}>
            <Text variant="body" align="ui">Slow mode</Text>
            <Text variant="footnote" tone="muted" align="ui">Members can send one message per interval. Admins are exempt.</Text>
            <View style={styles.chips}>
              {(view.slowModeChoices?.length ? view.slowModeChoices : [0, 10, 30, 60, 300]).map(s => (
                <Chip key={s} label={SLOW_LABEL(s)} size="sm" selected={settings.slowModeSeconds === s} onPress={() => editable && void write('slowModeSeconds', s)} />
              ))}
            </View>
          </View>
          <View style={[styles.row, !editable ? styles.dim : null]}>
            <Text variant="body" align="ui">New members</Text>
            <Text variant="footnote" tone="muted" align="ui">Can’t send links or media for their first…</Text>
            <View style={styles.chips}>
              {NEWCOMER.map(n => (
                <Chip key={n.value} label={n.label} size="sm" selected={settings.newMemberRestrictMinutes === n.value} onPress={() => editable && void write('newMemberRestrictMinutes', n.value)} />
              ))}
            </View>
          </View>
        </RowGroup>

        <GroupLabel>History</GroupLabel>
        <RowGroup inset={16}>
          <View style={[styles.row, !editable ? styles.dim : null]}>
            <Text variant="body" align="ui">What new members can see</Text>
            <SegmentedControl
              options={HISTORY}
              value={settings.historyMode}
              onChange={v => { if (editable) void write('historyMode', v) }}
              style={styles.segment}
            />
          </View>
          <ListRow
            title="Disappearing messages"
            subtitle="Applies to new messages only. Files are removed too."
            accessory={{ kind: 'value', text: DISAPPEARING(settings.disappearingSeconds) }}
            onPress={() => router.push(`/chat/${convId}/disappearing`)}
          />
        </RowGroup>

        <GroupFooter>
          {view.memberCount} of {view.maxMembers} members.{!editable && !denied ? ' Only admins can change these.' : ''}
        </GroupFooter>
      </ScreenScroll>

      <ConfirmSheet
        visible={confirmAnnounce.visible}
        onClose={confirmAnnounce.close}
        title="Only admins can send?"
        message="Members will no longer be able to send messages, but they can still react. Continue?"
        confirmLabel="Continue"
        onConfirm={() => { confirmAnnounce.close(); void write('sendMode', 'ADMINS_ONLY') }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  pad: { paddingHorizontal: space.lg, paddingBottom: space.sm2 },
  row: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  rowText: { gap: space.xxs },
  dim: { opacity: 0.5 },
  segment: { marginTop: space.xxs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs2, marginTop: space.xs },
})
