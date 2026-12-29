/* =========================================================
   Step 9 of 11: find people you know.

   Explainer FIRST (three lines + two choices). Only when the person
   presses Continue is anything asked of the phone: see
   hooks/useContactsFinder.ts for the order and the platform rules.
   Minors never see this step (it is skipped without a word). A
   denial is never asked about twice. "Not now" is always there.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '@/shared/theme/tokens'
import { Button, ConfirmSheet, Spinner, toast, useSheetState } from '@/shared/ui'
import { ContactsExplainer, ContactsProgress, ContactsResults } from '../components/ContactsPanel'
import { InlineMessage } from '../components/InlineMessage'
import { StepLayout } from '../components/StepLayout'
import { useContactsFinder } from '../hooks/useContactsFinder'
import { useOnboardingAdvance } from '../hooks/useOnboardingAdvance'
import { useOnboardingText } from '../lib/useOnboardingText'
import { useBackLock } from '../state/chrome'

export default function ContactsScreen() {
  const { t: tr, tn } = useOnboardingText()
  const adv = useOnboardingAdvance('contacts')
  const f = useContactsFinder('onboarding')
  const useAll = useSheetState()
  const disconnect = useSheetState()
  const [disconnecting, setDisconnecting] = React.useState(false)
  const working = f.phase === 'reading' || f.phase === 'working'
  useBackLock(working)

  /* A minor never sees this step: on to the next one, no message. */
  const next = adv.next
  React.useEffect(() => { if (f.phase === 'minor') next() }, [f.phase, next])
  if (f.phase === 'minor') return null

  const notNow = async () => { await f.declineAndSave(); adv.next() }
  const doDisconnect = async () => {
    setDisconnecting(true)
    const removed = await f.disconnect()
    setDisconnecting(false)
    disconnect.close()
    if (removed !== null) toast.ok(tn('onb.contacts.removed', removed))
  }

  const footer = (() => {
    switch (f.phase) {
      case 'loading': return <Button label={tr('onb.notNow')} onPress={notNow} variant="ghost" size="md" block />
      case 'offline': return (<View style={styles.actions}><Button label={tr('onb.retry')} onPress={() => void f.reload()} variant="primary" size="lg" block /><Button label={tr('onb.notNow')} onPress={adv.next} variant="ghost" size="md" block /></View>)
      case 'explain': return (<View style={styles.actions}><Button label={tr('onb.continue')} onPress={() => void f.start()} variant="primary" size="lg" block /><Button label={tr('onb.notNow')} onPress={notNow} variant="ghost" size="md" block /></View>)
      case 'working': return <Button label={tr('onb.contacts.cancel')} onPress={f.cancel} variant="ghost" size="md" block />
      case 'reading': return null
      default: return <Button label={tr('onb.continue')} onPress={adv.next} variant="primary" size="lg" block />
    }
  })()

  return (
    <StepLayout title={tr('onb.contacts.title')} subtitle={tr('onb.contacts.subtitle')} footer={footer}>
      {f.phase === 'loading' ? <View style={styles.center}><Spinner label={tr('onb.loading')} /></View> : null}
      {f.phase === 'offline' ? <InlineMessage text={tr(f.error ?? 'onb.err.offline')} /> : null}
      {f.phase === 'explain' ? <ContactsExplainer f={f} /> : null}
      {working ? <ContactsProgress f={f} /> : null}
      {f.phase === 'result' || f.phase === 'denied' || f.phase === 'unavailable' ? <ContactsResults f={f} onUseAll={useAll.open} onDisconnect={disconnect.open} /> : null}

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
        loading={disconnecting}
        onConfirm={() => void doDisconnect()}
      />
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  actions: { gap: space.xs },
  center: { alignItems: 'center', paddingVertical: space.xxl },
})
