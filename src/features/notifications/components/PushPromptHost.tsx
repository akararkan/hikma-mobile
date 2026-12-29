/* =========================================================
   Pre-permission sheet + denied banner (brief §4).

   <PushPromptHost/> lives once in the signed-in layout. A screen reports a
   moment with requestPushPrompt('first_message' | 'first_follow' | 'first_post');
   the host runs the pure policy (permissionPrompt.ts) against the OS state and
   the persisted cooldown, and only then shows ONE AppSheet (fit): a one-line
   promise, "Allow" and "Not now". Only Allow triggers the system dialog.
   Never at first launch; "Not now" waits 14 days and a new moment, max 3 times.
   <PushDeniedBanner/> is the calm line for the inbox / settings when the OS has
   it off: Open settings, dismissable, not repeated for 14 days.
   ========================================================= */
import React from 'react'
import { Linking, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { AppSheet, Button, Icon, Text, Touchable } from '@/shared/ui'
import { storage } from '@/shared/storage/storage'
import { enablePush, pushPermissionState } from '@/shared/push/pushNotify'
import {
  EMPTY_PROMPT_STATE, afterAllow, afterBannerDismiss, afterDecline, decidePrompt, parsePromptState,
  type Moment, type OsPermission, type PromptState,
} from '../lib/permissionPrompt'
import { onPushPrompt } from '../lib/pushPromptBus'

const KEY = 'ika_push_prompt_v1'
const load = (): PromptState => { try { return parsePromptState(storage.getItem(KEY)) } catch { return EMPTY_PROMPT_STATE } }
const save = (s: PromptState) => { try { storage.setItem(KEY, JSON.stringify(s)) } catch { /* best effort */ } }

async function osPermission(): Promise<OsPermission> {
  const s = await pushPermissionState()
  if (s === 'granted' || s === 'unregistered') return 'granted'          // permission given; registration is refreshed elsewhere
  if (s === 'denied') return 'denied'
  return 'undetermined'                                                    // 'unsupported' (web / simulator) never prompts either: see below
}

export function PushPromptHost() {
  const { t } = useTranslation()
  const [moment, setMoment] = React.useState<Moment | null>(null)

  React.useEffect(() => onPushPrompt(m => {
    void (async () => {
      const raw = await pushPermissionState()
      if (raw === 'unsupported') return                                   // nothing to ask for on this platform
      const decision = decidePrompt(await osPermission(), m, load(), Date.now())
      if (decision.action === 'show_pre_permission') setMoment(decision.moment)
      // The denied banner is NOT a popup: it lives in the inbox / settings (PushDeniedBanner), never interrupts a message send.
    })()
  }), [])

  const close = () => setMoment(null)
  const allow = async () => {
    if (!moment) return
    save(afterAllow(load(), moment))
    close()
    try { await enablePush() } catch { /* the settings screen shows the resulting state */ }
  }
  const notNow = () => { if (moment) save(afterDecline(load(), moment, Date.now())); close() }

  return (
    <AppSheet
      visible={moment !== null}
      onClose={notNow}
      title={t('notif.permission.title')}
      detents={['fit']}
      footer={(
        <View style={{ gap: space.sm }}>
          <Button label={t('notif.permission.allow')} onPress={allow} block />
          <Button label={t('notif.permission.notNow')} onPress={notNow} variant="ghost" block />
        </View>
      )}
    >
      <Text variant="body" tone="muted" align="ui">{t('notif.permission.body')}</Text>
    </AppSheet>
  )
}

/** The calm "Notifications are off for Nibras" line. Renders nothing unless the OS has push denied AND it was not dismissed
 *  in the last 14 days. */
export function PushDeniedBanner() {
  const { t } = useTranslation()
  const th = useTheme()
  const c = th.colors
  const [show, setShow] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    void (async () => {
      const raw = await pushPermissionState()
      if (!alive || raw === 'unsupported') return
      setShow(decidePrompt(await osPermission(), null, load(), Date.now()).action === 'show_settings_banner')
    })()
    return () => { alive = false }
  }, [])

  if (!show) return null
  const dismiss = () => { save(afterBannerDismiss(load(), Date.now())); setShow(false) }
  /* Two rows, so nothing can be pushed past the edge at 320 px with the largest text (the one-row version let the
     "Turn on" label and the close button squeeze past the screen end in Sorani at 200%): message + close on top,
     the action under the message. minWidth 0 lets the message shrink and wrap; the close target is a fixed 44 px box. */
  return (
    <View
      accessibilityRole="alert"
      style={{ marginHorizontal: space.lg, marginVertical: space.sm, paddingVertical: space.sm, paddingStart: space.md, paddingEnd: space.xs, borderRadius: radius.md, backgroundColor: c.accentSoft, overflow: 'hidden' }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={{ paddingTop: space.xs }}><Icon name="bell" size={20} color={c.accentInk} /></View>
        <Text variant="footnote" style={{ flex: 1, minWidth: 0, paddingTop: space.sm }}>{t('notif.inbox.permissionBanner')}</Text>
        <Touchable feedback="none" onPress={dismiss} accessibilityRole="button" accessibilityLabel={t('shareui.close')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon name="close" size={16} color={c.textMuted} />
        </Touchable>
      </View>
      <Touchable feedback="none" onPress={() => { void Linking.openSettings() }} accessibilityRole="button" accessibilityLabel={t('notif.permission.openSettings')} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingStart: 20 + space.md, paddingEnd: space.md }}>
        <Text variant="footnote" weight="700" tone="accent">{t('notif.inbox.turnOn')}</Text>
      </Touchable>
    </View>
  )
}
