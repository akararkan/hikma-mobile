/* =========================================================
   Notification settings v2 (brief §5): categories with separate Push and
   Inbox switches (Security is locked on), pause, quiet hours, preview mode
   and the app-icon badge. Stored on the SERVER, so a change takes effect on
   every device at once. Optimistic with rollback; every string is a key.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { errorText } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import { space } from '@/shared/theme/tokens'
import {
  ErrorState, Field, GroupFooter, GroupLabel, Header, ListRow, RowGroup, Screen, ScreenScroll, SegmentedControl, SkeletonList, toast,
} from '@/shared/ui'
import { notificationPrefs } from '../services/notificationPrefs'
import {
  isValidTime, pauseState, validQuietHours, withCategory,
  type BadgeMode, type PauseDuration, type PrefsDoc, type PreviewMode,
} from '../lib/preferences'
import { groupOfCategory } from '../lib/preferences'

export default function NotificationPreferencesScreen() {
  const { t } = useTranslation()
  /* The document loads through useAsync (the app's sanctioned load-in-effect hook); edits patch it optimistically via setData. */
  const loaded = useAsync<PrefsDoc>(() => notificationPrefs.get())
  const doc = loaded.data
  const setDoc = loaded.setData
  const error = loaded.error ? errorText(loaded.error) : null
  /* `now` only matters for the pause countdown label; refreshed every 30 s from a timer (never read in render). */
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id) }, [])
  const [times, setTimes] = React.useState<{ start: string; end: string } | null>(null)
  const start = times?.start ?? doc?.prefs.quietHours.start ?? ''
  const end = times?.end ?? doc?.prefs.quietHours.end ?? ''
  const setStart = (v: string) => setTimes({ start: v, end })
  const setEnd = (v: string) => setTimes({ start, end: v })

  /* Optimistic write: apply locally, send, adopt the server's document, roll back with a message on failure. */
  const write = async (optimistic: PrefsDoc, body: Parameters<typeof notificationPrefs.put>[0]) => {
    const before = doc
    setDoc(optimistic)
    try { setDoc(await notificationPrefs.put(body)) } catch (e) { setDoc(before); toast.error(errorText(e)) }
  }

  if (error) return <Screen background="sunken"><Header back title={t('notif.settings.title')} /><ErrorState error={loaded.error} onRetry={() => void loaded.reload()} /></Screen>
  if (!doc) return <Screen background="sunken"><Header back title={t('notif.settings.title')} /><SkeletonList count={8} /></Screen>

  const pause = pauseState(doc.prefs.pausedUntil, now)
  const pauseValue: PauseDuration | '' = pause.kind === 'off' ? 'OFF' : pause.kind === 'indefinite' ? 'INDEFINITE' : ''
  const quiet = doc.prefs.quietHours

  const setPause = async (d: PauseDuration) => {
    try { const r = await notificationPrefs.pause(d); setDoc(cur => (cur ? { ...cur, prefs: { ...cur.prefs, pausedUntil: r.pausedUntil } } : cur)) } catch (e) { toast.error(errorText(e)) }
  }
  const saveTimes = (s: string, e: string) => {
    if (!validQuietHours({ start: s, end: e })) return
    void write({ ...doc, prefs: { ...doc.prefs, quietHours: { ...quiet, start: s, end: e } } }, { prefs: { quietHours: { ...quiet, start: s, end: e } } })
  }

  return (
    <Screen background="sunken">
      <Header back title={t('notif.settings.title')} />
      <ScreenScroll>
        <GroupLabel>{t('notif.settings.pauseTitle')}</GroupLabel>
        <RowGroup>
          <View style={{ padding: space.md }}>
            <SegmentedControl
              value={pauseValue}
              onChange={v => void setPause(v as PauseDuration)}
              options={[
                { value: '1H', label: t('notif.settings.pauseHour') },
                { value: '8H', label: t('notif.settings.pauseEight') },
                { value: 'TOMORROW', label: t('notif.settings.pauseTomorrow') },
                { value: 'INDEFINITE', label: t('notif.settings.pauseUntilOn') },
              ]}
            />
          </View>
          {pause.kind !== 'off' ? <ListRow title={t('notif.settings.pauseOff')} icon="bell" iconTone="neutral" onPress={() => void setPause('OFF')} /> : null}
        </RowGroup>

        {doc.categories.map(cat => {
          const group = groupOfCategory(cat.category)
          const label = group ? t(`notif.settings.group.${group}`) : cat.category
          return (
            <View key={cat.category}>
              <GroupLabel>{label}</GroupLabel>
              <RowGroup>
                <ListRow
                  title={t('notif.settings.pushLabel')}
                  accessory={{ kind: 'switch', value: cat.push, disabled: cat.locked, onValueChange: v => void write(withCategory(doc, cat.category, { push: v }), { categories: [{ category: cat.category, push: v }] }) }}
                />
                <ListRow
                  title={t('notif.settings.inboxLabel')}
                  accessory={{ kind: 'switch', value: cat.inbox, disabled: cat.locked, onValueChange: v => void write(withCategory(doc, cat.category, { inbox: v }), { categories: [{ category: cat.category, inbox: v }] }) }}
                />
              </RowGroup>
              {cat.locked ? <GroupFooter>{t('notif.settings.lockedHint')}</GroupFooter> : null}
            </View>
          )
        })}

        <GroupLabel>{t('notif.settings.quietTitle')}</GroupLabel>
        <RowGroup>
          <ListRow
            title={t('notif.settings.quietTitle')}
            accessory={{ kind: 'switch', value: quiet.enabled, onValueChange: v => void write({ ...doc, prefs: { ...doc.prefs, quietHours: { ...quiet, enabled: v } } }, { prefs: { quietHours: { ...quiet, enabled: v } } }) }}
          />
          {quiet.enabled ? (
            <View style={{ flexDirection: 'row', gap: space.md, padding: space.md }}>
              <View style={{ flex: 1 }}>
                <Field label={t('notif.settings.quietStart')} value={start} onChangeText={setStart} onBlur={() => saveTimes(start, end)} placeholder="22:00" keyboardType="numbers-and-punctuation" maxLength={5} error={isValidTime(start) ? undefined : ' '} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={t('notif.settings.quietEnd')} value={end} onChangeText={setEnd} onBlur={() => saveTimes(start, end)} placeholder="07:00" keyboardType="numbers-and-punctuation" maxLength={5} error={isValidTime(end) ? undefined : ' '} />
              </View>
            </View>
          ) : null}
        </RowGroup>
        <GroupFooter>{t('notif.settings.quietHint')}</GroupFooter>

        <GroupLabel>{t('notif.settings.previewTitle')}</GroupLabel>
        <RowGroup>
          <View style={{ padding: space.md }}>
            <SegmentedControl
              value={doc.prefs.previewMode}
              onChange={v => void write({ ...doc, prefs: { ...doc.prefs, previewMode: v as PreviewMode } }, { prefs: { previewMode: v as PreviewMode } })}
              options={[
                { value: 'ALWAYS', label: t('notif.settings.previewAlways') },
                { value: 'WHEN_UNLOCKED', label: t('notif.settings.previewUnlocked') },
                { value: 'NEVER', label: t('notif.settings.previewNever') },
              ]}
            />
          </View>
        </RowGroup>

        <GroupLabel>{t('notif.settings.badgeTitle')}</GroupLabel>
        <RowGroup>
          <View style={{ padding: space.md }}>
            <SegmentedControl
              value={doc.prefs.appIconBadge}
              onChange={v => void write({ ...doc, prefs: { ...doc.prefs, appIconBadge: v as BadgeMode } }, { prefs: { appIconBadge: v as BadgeMode } })}
              options={[
                { value: 'MESSAGES', label: t('notif.settings.badgeMessages') },
                { value: 'ALL', label: t('notif.settings.badgeAll') },
                { value: 'OFF', label: t('notif.settings.badgeOff') },
              ]}
            />
          </View>
        </RowGroup>
      </ScreenScroll>
    </Screen>
  )
}
