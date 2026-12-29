/* =========================================================
   Step 11 of 11: stay in the loop.

   An explainer first; the OS prompt only when the person presses
   "Turn on notifications" (through the app's one push wrapper,
   shared/push/pushNotify, which sits on shared/device). After a
   denial the app NEVER asks again: it says so and offers "Open
   Settings". Where push cannot work (a simulator, the web, an iPhone
   build without the push entitlement) the answer is plain, not an
   error, and setup carries on. Finishing writes `done` and opens Home.
   ========================================================= */
import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, Text, type IconName } from '@/shared/ui'
import { enablePush, pushPermissionState, type PushState } from '@/shared/push/pushNotify'
import { InlineMessage } from '../components/InlineMessage'
import { Notice } from '../components/Notice'
import { StepLayout } from '../components/StepLayout'
import { useOnboardingAdvance } from '../hooks/useOnboardingAdvance'
import { useOnboardingText } from '../lib/useOnboardingText'
import { useBackLock } from '../state/chrome'

const LINES: readonly { icon: IconName; key: 'onb.notif.l1' | 'onb.notif.l2' | 'onb.notif.l3' }[] = [
  { icon: 'comment', key: 'onb.notif.l1' },
  { icon: 'chat', key: 'onb.notif.l2' },
  { icon: 'personAdd', key: 'onb.notif.l3' },
]

export default function NotificationsStepScreen() {
  const t = useTheme()
  const { t: tr } = useOnboardingText()
  const adv = useOnboardingAdvance('notifications')
  const [state, setState] = React.useState<PushState | null>(null)   // what the OS says now (null = not looked yet)
  const [asked, setAsked] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  useBackLock(busy)

  /* Looking is not asking: it tells whether to offer the prompt at all. */
  React.useEffect(() => {
    let alive = true
    void pushPermissionState().then(s => { if (alive) setState(s) }).catch(() => { if (alive) setState('unsupported') })
    return () => { alive = false }
  }, [])

  const turnOn = async () => {
    if (busy) return
    setBusy(true)
    try { setState(await enablePush()) } catch { setState('unregistered') }
    setAsked(true)
    setBusy(false)
  }

  const on = state === 'granted'
  const denied = state === 'denied'
  const allowedNoDelivery = state === 'unregistered'
  const unsupported = state === 'unsupported'
  /* The prompt is offered only while it can still be answered: never after a denial, never where it cannot work. */
  const canAsk = !asked && (state === 'undetermined' || state === null)

  return (
    <StepLayout
      title={tr('onb.notif.title')}
      subtitle={tr('onb.notif.subtitle')}
      footer={
        <View style={styles.actions}>
          {canAsk ? (
            <>
              <Button label={tr('onb.notif.turnOn')} onPress={() => void turnOn()} variant="primary" size="lg" block loading={busy} disabled={state === null} />
              <Button label={tr('onb.notNow')} onPress={adv.next} variant="ghost" size="md" block disabled={busy} />
            </>
          ) : (
            <Button label={tr('onb.notif.finish')} onPress={adv.next} variant="primary" size="lg" block />
          )}
        </View>
      }
    >
      <View style={styles.lines}>
        {LINES.map(l => (
          <View key={l.key} style={styles.line}>
            <Icon name={l.icon} size={20} color={t.colors.accentText} />
            <Text variant="body" align="ui" style={styles.flex}>{tr(l.key)}</Text>
          </View>
        ))}
      </View>
      {on ? <InlineMessage tone="success" text={tr('onb.notif.on')} /> : null}
      {allowedNoDelivery ? <InlineMessage tone="muted" text={tr('onb.notif.allowedNoDelivery')} /> : null}
      {unsupported ? <InlineMessage tone="muted" text={tr('onb.notif.unsupported')} /> : null}
      {denied ? (
        <Notice tone="warning" icon="mutedBell" actionLabel={tr('onb.openSettings')} onAction={() => { void Linking.openSettings() }}>
          {tr('onb.notif.denied')}
        </Notice>
      ) : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  actions: { gap: space.xs },
  lines: { gap: space.lg },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
})
