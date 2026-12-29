/* =========================================================
   Settings > Contacts: the consent screen that replaces the old
   "sync hashes from the phone" button.

   Shows the status, the two choices (tell me when people I know join;
   who can find me by my number), "Find people I know" (the same flow
   as sign-up step 9, run again) and "Disconnect and delete", which
   removes every stored number code and switches the features off, and
   says how many were removed. The old upload endpoint is no longer
   called from here.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { ContactsExplainer, ContactsProgress, ContactsResults } from '@/features/signup/components/ContactsPanel'
import { InlineMessage } from '@/features/signup/components/InlineMessage'
import { useContactsFinder } from '@/features/signup/hooks/useContactsFinder'
import { useOnboardingText } from '@/features/signup/lib/useOnboardingText'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, ConfirmSheet, GroupLabel, Header, ListRow, RowGroup, Screen, ScreenScroll, Spinner, toast, useSheetState } from '@/shared/ui'

export default function SettingsContactsScreen() {
  const t = useTheme()
  const { t: tr, tn } = useOnboardingText()
  const f = useContactsFinder('settings')
  const useAll = useSheetState()
  const disconnect = useSheetState()
  const [busy, setBusy] = React.useState(false)
  const working = f.phase === 'reading' || f.phase === 'working'
  const on = f.status?.syncEnabled === true
  const when = f.status?.syncedAt ? new Date(f.status.syncedAt).toLocaleDateString() : null
  const pad = { paddingHorizontal: t.layout.screenPadding, gap: space.md } as const

  const doDisconnect = async () => {
    setBusy(true)
    const removed = await f.disconnect()
    setBusy(false)
    disconnect.close()
    if (removed !== null) toast.ok(tn('onb.contacts.removed', removed))
  }

  return (
    <Screen background="sunken">
      <Header back title={tr('onb.settings.contacts.title')} />
      <ScreenScroll>
        {f.phase === 'loading' ? <View style={{ alignItems: 'center', paddingVertical: space.xxl }}><Spinner label={tr('onb.loading')} /></View> : null}
        {f.phase === 'offline' ? (
          <View style={[pad, { paddingTop: space.md }]}>
            <InlineMessage text={tr(f.error ?? 'onb.err.offline')} />
            <Button label={tr('onb.retry')} onPress={() => void f.reload()} variant="tinted" size="md" block />
          </View>
        ) : null}
        {f.phase === 'minor' ? <View style={[pad, { paddingTop: space.md }]}><ContactsResults f={f} onUseAll={useAll.open} onDisconnect={disconnect.open} /></View> : null}

        {f.status && f.phase !== 'minor' && f.phase !== 'loading' && f.phase !== 'offline' ? (
          <>
            <GroupLabel>{tr('onb.settings.contacts.statusLabel')}</GroupLabel>
            <RowGroup>
              <ListRow
                title={on ? tr('onb.settings.contacts.on') : tr('onb.settings.contacts.off')}
                subtitle={when ? tr('onb.settings.contacts.lastChecked', { date: when }) : tr('onb.settings.contacts.neverChecked')}
                icon="contacts"
                iconTone={on ? 'success' : 'neutral'}
              />
            </RowGroup>

            <GroupLabel>{tr('onb.settings.contacts.switches')}</GroupLabel>
            <View style={pad}><ContactsExplainer f={f} /></View>

            <View style={[pad, { paddingTop: space.lg }]}>
              {working ? (
                <>
                  <ContactsProgress f={f} />
                  {f.phase === 'working' ? <Button label={tr('onb.contacts.cancel')} onPress={f.cancel} variant="ghost" size="md" block /> : null}
                </>
              ) : (
                <Button label={tr(f.ran || on ? 'onb.settings.contacts.rerunAgain' : 'onb.settings.contacts.rerun')} onPress={() => void f.start()} variant="primary" size="lg" block />
              )}
              {f.phase === 'result' || f.phase === 'denied' || f.phase === 'unavailable' ? <ContactsResults f={f} onUseAll={useAll.open} onDisconnect={disconnect.open} /> : on && !working ? (
                <Button label={tr('onb.contacts.disconnect')} onPress={disconnect.open} variant="ghost" size="md" block />
              ) : null}
            </View>
          </>
        ) : null}
      </ScreenScroll>

      <ConfirmSheet
        visible={useAll.visible}
        onClose={useAll.close}
        title={tr('onb.contacts.useAllTitle')}
        message={tr('onb.contacts.useAllMessage')}
        confirmLabel={tr('onb.contacts.useAllConfirm')}
        onConfirm={() => { useAll.close(); void f.start({ all: true }) }}
      />
      <ConfirmSheet
        visible={disconnect.visible}
        onClose={disconnect.close}
        title={tr('onb.contacts.disconnectTitle')}
        message={tr('onb.contacts.disconnectMessage')}
        confirmLabel={tr('onb.contacts.disconnect')}
        destructive
        loading={busy}
        onConfirm={() => void doDisconnect()}
      />
    </Screen>
  )
}
