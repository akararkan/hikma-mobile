/* =========================================================
   Suggestions and follows (docs/suggestions/BRIEF.md §4.5).

   · Suggest my account to others — off means nobody is shown
     your account in a suggestion or in Popular, from their very
     next request. People who follow you already are not affected.
   · One switch per notification kind. Popular picks start off.
     A kind that is off is never pushed; its items still appear
     in the app.
   · Quiet hours, in this phone's time zone: no suggestion push
     inside them.
   · Clear my dismissed suggestions, with a confirm.
   Finding people from phone contacts is not part of this (it
   needs consent and a legal check first).
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { api, errorText } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import { pluralize } from '@/shared/lib/plural'
import { useTheme } from '@/shared/theme/ThemeProvider'
import {
  ActionSheet, ConfirmSheet, ErrorState, GroupFooter, GroupLabel, Header, ListRow, RowGroup, Screen, ScreenScroll,
  SkeletonList, toast,
} from '@/shared/ui'
import type { SuggestionSettings } from '../types'
import { deviceTimeZone, sendTimeZoneIfChanged } from '../services/timeZone'

const TEXT = {
  title: 'Suggestions and follows',
  you: 'Your account',
  suggestMe: 'Suggest my account to others',
  suggestMeFoot: 'When this is off, your account is not shown in anyone’s suggestions or in Popular. People who already follow you are not affected.',
  notifications: 'Notifications',
  followBack: 'Follow-back notifications',
  followBackSub: 'When someone you don’t follow follows you',
  friendJoined: 'Someone you may know joined',
  weekly: 'Weekly suggestions',
  weeklySub: 'A few accounts you may like, once a week',
  popularPick: 'Popular picks',
  popularPickSub: 'A popular account you may like, at most twice a month',
  notifFoot: 'A kind that is off is never sent as a notification. Its items still show inside the app.',
  quiet: 'Quiet hours',
  starts: 'Starts',
  ends: 'Ends',
  quietFoot: (tz: string | null) => `No suggestion notifications between these hours${tz ? `, in your phone’s time zone (${tz})` : ''}. They wait until the morning or are dropped if they are too old by then.`,
  dismissed: 'Dismissed suggestions',
  clear: 'Clear my dismissed suggestions',
  clearFoot: 'Accounts you hid with ✕ or “Don’t suggest again” can be suggested to you again.',
  clearTitle: 'Clear dismissed suggestions?',
  clearBody: 'Everyone you hid can be suggested to you again. This cannot be undone.',
  clearConfirm: 'Clear',
  cleared: { one: '{count} dismissed suggestion cleared', other: '{count} dismissed suggestions cleared' },
  saveFailed: 'Could not change that setting.',
}

const START_HOURS = [20, 21, 22, 23, 0]
const END_HOURS = [6, 7, 8, 9, 10]
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`

export default function SuggestionSettingsScreen() {
  const t = useTheme()
  const block = useAsync<SuggestionSettings>(() => api.suggestions.settings(), { deps: [] })
  const [saving, setSaving] = React.useState(false)
  const [pick, setPick] = React.useState<'start' | 'end' | null>(null)
  const [confirmClear, setConfirmClear] = React.useState(false)
  const [clearing, setClearing] = React.useState(false)

  React.useEffect(() => {
    if (block.data) void sendTimeZoneIfChanged(block.data.timeZone)
  }, [block.data])

  const write = async (patch: Partial<SuggestionSettings>) => {
    setSaving(true)
    const previous = block.data
    block.setData((prev: any) => ({ ...(prev || {}), ...patch }))
    try {
      block.setData(await api.suggestions.updateSettings(patch))
    } catch (e) {
      block.setData(previous ?? null)
      toast.error(errorText(e, TEXT.saveFailed))
    } finally {
      setSaving(false)
    }
  }

  if (block.loading) {
    return <Screen background="sunken"><Header back title={TEXT.title} /><SkeletonList count={7} /></Screen>
  }
  if (block.error || !block.data) {
    return <Screen background="sunken"><Header back title={TEXT.title} /><ErrorState error={block.error} onRetry={block.reload} /></Screen>
  }

  const d = block.data
  const sw = (value: boolean, key: keyof SuggestionSettings) =>
    ({ kind: 'switch' as const, value, onValueChange: (v: boolean) => void write({ [key]: v } as Partial<SuggestionSettings>) })

  return (
    <Screen background="sunken">
      <Header back title={TEXT.title} />
      <ScreenScroll refreshing={block.refreshing} onRefresh={block.refresh}>
        <View style={{ height: t.layout.screenPadding }} />
        <GroupLabel>{TEXT.you}</GroupLabel>
        <RowGroup>
          <ListRow title={TEXT.suggestMe} icon="personAdd" iconTone="accent" disabled={saving} accessory={sw(d.suggestMe, 'suggestMe')} />
        </RowGroup>
        <GroupFooter>{TEXT.suggestMeFoot}</GroupFooter>

        <GroupLabel>{TEXT.notifications}</GroupLabel>
        <RowGroup>
          <ListRow title={TEXT.followBack} subtitle={TEXT.followBackSub} icon="bell" iconTone="neutral" disabled={saving} accessory={sw(d.followBack, 'followBack')} />
          <ListRow title={TEXT.friendJoined} icon="people" iconTone="neutral" disabled={saving} accessory={sw(d.friendJoined, 'friendJoined')} />
          <ListRow title={TEXT.weekly} subtitle={TEXT.weeklySub} icon="clock" iconTone="neutral" disabled={saving} accessory={sw(d.weeklySuggestions, 'weeklySuggestions')} />
          <ListRow title={TEXT.popularPick} subtitle={TEXT.popularPickSub} icon="star" iconTone="neutral" disabled={saving} accessory={sw(d.popularPick, 'popularPick')} />
        </RowGroup>
        <GroupFooter>{TEXT.notifFoot}</GroupFooter>

        <GroupLabel>{TEXT.quiet}</GroupLabel>
        <RowGroup>
          <ListRow title={TEXT.starts} icon="moon" iconTone="neutral" disabled={saving}
            accessory={{ kind: 'value', text: clock(d.quietStartHour), chevron: true }} onPress={() => setPick('start')} />
          <ListRow title={TEXT.ends} icon="moon" iconTone="neutral" disabled={saving}
            accessory={{ kind: 'value', text: clock(d.quietEndHour), chevron: true }} onPress={() => setPick('end')} />
        </RowGroup>
        <GroupFooter>{TEXT.quietFoot(d.timeZone ?? deviceTimeZone())}</GroupFooter>

        <GroupLabel>{TEXT.dismissed}</GroupLabel>
        <RowGroup>
          <ListRow title={TEXT.clear} icon="trash" iconTone="danger" disabled={clearing} onPress={() => setConfirmClear(true)} />
        </RowGroup>
        <GroupFooter>{TEXT.clearFoot}</GroupFooter>
      </ScreenScroll>

      <ActionSheet
        visible={!!pick}
        onClose={() => setPick(null)}
        title={pick === 'start' ? TEXT.starts : TEXT.ends}
        actions={(pick === 'start' ? START_HOURS : END_HOURS).map(h => ({
          label: clock(h),
          icon: (pick === 'start' ? d.quietStartHour : d.quietEndHour) === h ? 'check' : undefined,
          onPress: () => { const k = pick; setPick(null); void write(k === 'start' ? { quietStartHour: h } : { quietEndHour: h }) },
        }))}
      />
      <ConfirmSheet
        visible={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={TEXT.clearTitle}
        message={TEXT.clearBody}
        confirmLabel={TEXT.clearConfirm}
        icon="trash"
        destructive
        loading={clearing}
        onConfirm={() => {
          setConfirmClear(false)
          setClearing(true)
          api.suggestions.clearDismissals()
            .then(n => toast.ok(pluralize('en', n, TEXT.cleared)))
            .catch(e => toast.error(errorText(e)))
            .finally(() => setClearing(false))
        }}
      />
    </Screen>
  )
}
