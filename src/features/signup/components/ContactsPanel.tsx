/* =========================================================
   The contacts step's body, drawn from useContactsFinder's phase.
   Used by step 9 and by Settings > Contacts, so the two can never
   say different things.

     <ContactsExplainer/>  what we do and don't do, and the two choices
     <ContactsProgress/>   reading / "Checking 1,240 numbers..." / Cancel
     <ContactsResults/>    who was found (server cards, never a number),
                           "Choose more", denied, unavailable, minor

   Every sentence is a string key; nothing here ever receives a phone
   number, only the server's account cards.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, ListRow, RowGroup, Spinner, Text, type IconName } from '@/shared/ui'
import type { SuggestFollow } from '@/features/suggestions/lib/suggestion'
import { useFollowToggle } from '../hooks/useFollowToggle'
import type { useContactsFinder } from '../hooks/useContactsFinder'
import { stopKey } from '../lib/contactsFlow'
import { useOnboardingText } from '../lib/useOnboardingText'
import { DiscoverableChoice } from './DiscoverableChoice'
import { InlineMessage } from './InlineMessage'
import { Notice } from './Notice'
import { PersonRow } from './PersonRow'

type Finder = ReturnType<typeof useContactsFinder>

const LINES: readonly { icon: IconName; key: 'onb.contacts.line.numbers' | 'onb.contacts.line.coded' | 'onb.contacts.line.delete' }[] = [
  { icon: 'phone', key: 'onb.contacts.line.numbers' },
  { icon: 'lock', key: 'onb.contacts.line.coded' },
  { icon: 'trash', key: 'onb.contacts.line.delete' },
]

/** The explainer: always first. Three lines, then "Tell me when people I know join" (off) and "Who can find me by my number". */
export function ContactsExplainer({ f, showChoices = true }: { f: Finder; showChoices?: boolean }) {
  const { t: tr } = useOnboardingText()
  const t = useTheme()
  return (
    <View style={styles.stack}>
      <View style={styles.lines}>
        {LINES.map(l => (
          <View key={l.key} style={styles.line}>
            <Icon name={l.icon} size={18} color={t.colors.textMuted} style={styles.lineIcon} />
            <Text variant="callout" align="ui" style={styles.flex}>{tr(l.key)}</Text>
          </View>
        ))}
      </View>
      {showChoices ? (
        <>
          <RowGroup>
            <ListRow
              title={tr('onb.contacts.notify')}
              subtitle={tr('onb.contacts.notifyHint')}
              accessory={{ kind: 'switch', value: f.consent.notifyJoined, onValueChange: v => void f.setNotify(v), disabled: f.saving }}
            />
          </RowGroup>
          <Text variant="subhead" weight="600" align="ui">{tr('onb.contacts.discover.title')}</Text>
          <DiscoverableChoice value={f.consent.discoverableBy} onChange={v => void f.setDiscoverable(v)} disabled={f.saving} />
        </>
      ) : null}
      {f.error ? <InlineMessage text={tr(f.error)} /> : null}
    </View>
  )
}

/** Reading the address book, then "Checking N numbers…" with a bar. Cancel is the screen's button. */
export function ContactsProgress({ f }: { f: Finder }) {
  const t = useTheme()
  const { t: tr, tn } = useOnboardingText()
  if (f.phase === 'reading') return <View style={styles.center}><Spinner label={tr('onb.contacts.reading')} /><Text variant="callout" tone="muted" align="center">{tr('onb.contacts.reading')}</Text></View>
  const pct = f.progress.total > 0 ? Math.min(1, f.progress.done / f.progress.total) : 0
  const line = tn('onb.contacts.checking', f.progress.total)
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <Text variant="callout" tone="muted" align="center">{line}</Text>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={line}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
        style={[styles.rail, { backgroundColor: t.colors.border, borderRadius: t.radius.xs }]}
      >
        <View style={[styles.fill, { width: `${Math.round(pct * 100)}%`, backgroundColor: t.colors.accent, borderRadius: t.radius.xs }]} />
      </View>
    </View>
  )
}

/** What happened: the people found, why it stopped (if it did), and what the person can do next. */
export function ContactsResults({ f, onUseAll, onDisconnect }: { f: Finder; onUseAll: () => void; onDisconnect: () => void }) {
  const { t: tr, tn } = useOnboardingText()
  const follows = useFollowToggle()
  const stop = stopKey(f.stopped)
  const found = f.accounts.length
  const canDisconnect = f.ran || f.status?.syncEnabled === true

  if (f.phase === 'minor') return <Notice tone="info" icon="info">{tr('onb.contacts.minorSkipped')}</Notice>
  if (f.phase === 'denied') {
    return (
      <View style={styles.stack}>
        <Notice tone="warning" icon="lock">{tr('onb.contacts.denied')}</Notice>
        <Button label={tr('onb.openSettings')} onPress={f.openSettings} variant="tinted" size="md" block />
      </View>
    )
  }
  if (f.phase === 'unavailable') return <Notice tone="info" icon="info">{tr('onb.contacts.unavailable')}</Notice>

  return (
    <View style={styles.stack}>
      {stop ? <Notice tone={f.stopped === 'cancelled' ? 'info' : 'warning'} icon="info">{tr(stop)}</Notice> : null}

      {found > 0 ? (
        <View style={styles.stack} accessibilityLabel={tr('onb.contacts.peopleLabel')}>
          <Text variant="subhead" weight="600" align="ui" accessibilityRole="header">{tn('onb.contacts.found', found)}</Text>
          {f.accounts.map(a => {
            const cur: SuggestFollow = follows.status[a.id] ?? a.followStatus
            return <PersonRow key={a.id} account={a} follow={cur} onFollow={() => follows.toggle(a, cur)} />
          })}
        </View>
      ) : f.stopped === null && f.ran ? (
        <Text variant="callout" tone="muted" align="ui" accessibilityLiveRegion="polite">
          {f.noNumbers ? tr('onb.contacts.noNumbers') : f.consent.notifyJoined ? tr('onb.contacts.noneNotify') : tr('onb.contacts.none')}
        </Text>
      ) : null}

      {f.picker ? (
        <View style={styles.stack}>
          <Text variant="footnote" tone="muted" align="ui">{tr('onb.contacts.pickHint')}</Text>
          <Button label={tr(f.accounts.length > 0 || f.checked > 0 ? 'onb.contacts.pickAnother' : 'onb.contacts.pick')} onPress={() => void f.chooseMore()} variant="tinted" size="md" block />
          <Button label={tr('onb.contacts.useAll')} onPress={onUseAll} variant="ghost" size="md" block />
        </View>
      ) : null}

      {f.limited && f.platform === 'ios' ? (
        <View style={styles.stack}>
          <Text variant="footnote" tone="muted" align="ui">{tr('onb.contacts.limited')}</Text>
          <Button label={tr('onb.contacts.chooseMore')} onPress={() => void f.chooseMore()} variant="tinted" size="md" block />
        </View>
      ) : null}

      {canDisconnect ? <Button label={tr('onb.contacts.disconnect')} onPress={onDisconnect} variant="ghost" size="md" block /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  lines: { gap: space.md },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  lineIcon: { marginTop: space.xxs },
  flex: { flex: 1 },
  center: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  rail: { height: 6, width: '100%', overflow: 'hidden' },
  fill: { height: 6 },
})
