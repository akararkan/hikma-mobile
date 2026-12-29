/* =========================================================
   GuestGateHost: the one place the gate sheet, the nudge and the
   guest settings sheet are drawn, and the one place the gate port
   gets its handler (the same registration StepUpHost does for
   setStepUpPrompt). Mounted by (app)/_layout only while the person
   is a guest.

   It also:
     - opens the generic gate when the http layer saw a 401 for a
       request with no token (GATE_NEEDED);
     - puts back the appearance the guest chose on this phone.
   ========================================================= */
import React from 'react'
import { usePathname, useRouter, type Href } from 'expo-router'
import { on, GATE_NEEDED } from '@/shared/platform/appEvents.js'
import { setGateHandler } from '@/shared/session/gatePort'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { effectiveLocale, isLanguageConfirmed, setLanguageChoice } from '@/shared/i18n/languageChoice'
import { closeGate, closeGuestSettings, gate, leaveGate, settingsSnapshot, subscribeGate } from '../lib/gateBus'
import { openActionGate, openGenericGate } from '../lib/gateActions'
import { intentStore, nudgeStore, readGuestTheme } from '../lib/deviceStores'
import { coreOfAppPath } from '../lib/routeMap'
import { useGateState } from '../hooks/useGateState'
import { reportPrefill } from '../lib/reportLink'
import { openReportForm } from '../lib/openReportForm'
import { useGuestText } from '../lib/useGuestText'
import { GateSheet } from './GateSheet'
import { NudgeSheet } from './NudgeSheet'
import { GuestSettingsSheet } from './GuestSettingsSheet'
import { GuestShareSheet } from './GuestShareSheet'
import { closeGuestShare, shareSnapshot, subscribeShare } from '../lib/shareBus'

export function GuestGateHost() {
  const router = useRouter()
  const pathname = usePathname()
  const theme = useTheme()
  const view = useGateState()
  const { t } = useGuestText()
  const sharing = React.useSyncExternalStore(subscribeShare, shareSnapshot, shareSnapshot)
  const settingsOpen = React.useSyncExternalStore(subscribeGate, settingsSnapshot, settingsSnapshot)

  /* Handlers read the screen the person is on through a ref, so they keep one identity. */
  const here = React.useRef(coreOfAppPath(pathname))
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: handlers registered once must read the newest path
  here.current = coreOfAppPath(pathname)

  React.useEffect(() => {
    setGateHandler(req => { openActionGate(req, here.current) })
    const off = on(GATE_NEEDED, () => { openGenericGate(here.current) })
    return () => { setGateHandler(null); off() }
  }, [])

  const setThemeChoice = theme.setThemeChoice
  React.useEffect(() => {
    const saved = readGuestTheme()
    if (saved) setThemeChoice(saved)
  }, [setThemeChoice])

  /* A guest is never asked for a language before seeing content: the phone's own language is confirmed silently, once, so
     the first-run chooser (which stands in front of sign-in and sign-up) does not appear later. Settings can change it. */
  React.useEffect(() => {
    if (!isLanguageConfirmed()) setLanguageChoice(effectiveLocale(null), { confirm: true })
  }, [])

  const goSignup = React.useCallback(() => { intentStore.persist(); leaveGate(); router.push('/(auth)/sign-up' as Href) }, [router])
  const goLogin = React.useCallback(() => { intentStore.persist(); leaveGate(); router.push('/(auth)/sign-in' as Href) }, [router])
  const later = React.useCallback(() => {
    if (!gate.current()) return
    const was = closeGate()
    intentStore.clear()
    if (was?.source === 'nudge') nudgeStore.dismissed()
  }, [])

  /* "Report without an account" (report gate only): closes the sheet like Not now (nothing is remembered), then opens the web form in the browser, prefilled. */
  const reportTarget = view?.action === 'report' ? reportPrefill(view.target) : null
  const reportWithout = React.useCallback(() => {
    const was = gate.current()
    const target = reportPrefill(was?.target)
    later()
    void openReportForm(target, t('help.report.openFailed'))
  }, [later, t])

  return (
    <>
      <GateSheet visible={!!view && view.source !== 'nudge'} copy={view?.copy ?? 'gate.generic'} onSignup={goSignup} onLogin={goLogin} onLater={later} onReportWithout={reportTarget ? reportWithout : undefined} />
      <NudgeSheet visible={view?.source === 'nudge'} onSignup={goSignup} onLogin={goLogin} onLater={later} />
      <GuestSettingsSheet visible={settingsOpen} onClose={closeGuestSettings} />
      <GuestShareSheet subject={sharing} onClose={closeGuestShare} />
    </>
  )
}
