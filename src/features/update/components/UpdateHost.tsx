/* =========================================================
   UpdateHost: mounted ONCE, in the root layout, above both the guest
   and the signed-in navigators and above the sign-up and onboarding
   flows (docs/update/BRIEF.md 4.1, 4.3).

   It owns no rules. It starts the engine, tells it when the app comes
   back to the foreground, when the busy registry changes and when the
   API said HTTP 426, and draws what the engine decides:

     soft   -> SoftSheet (the app's AppSheet)
     force  -> ForceScreen (a Modal above everything)
     Android flexible download finished -> the "Update ready · Restart" snackbar

   The reel video pauses while a sheet or the force screen is up
   (shared/update/sheetOpenPort). On web it draws nothing.
   ========================================================= */
import React from 'react'
import { AppState } from 'react-native'
import type { Decision, VersionPolicy } from '@nibras/update-core'
import { showToast } from '@/shared/ui'
import { subscribeBusy } from '@/shared/update/busyPort'
import { updateSheetOpen } from '@/shared/update/sheetOpenPort'
import { setUpgradeHandler } from '@/shared/update/upgradePort'
import { useAndroidDownload, useUpdateRuntime, useUpdateUi } from '../hooks/useUpdate'
import { useUpdateText } from '../lib/useUpdateText'
import { ForceScreen } from './ForceScreen'
import { SoftSheet } from './SoftSheet'

export function UpdateHost() {
  const rt = useUpdateRuntime()
  const ui = useUpdateUi()
  const download = useAndroidDownload()
  const { t } = useUpdateText()

  /* Start: decide from the cached policy at once (no network), then the launch check. */
  React.useEffect(() => {
    if (!rt) return
    let alive = true
    void (async () => {
      await rt.engine.start()
      if (!alive) return
      void rt.android.resume()
      await rt.engine.launch()
    })()
    return () => { alive = false }
  }, [rt])

  /* Foreground: resume Play, re-read the installed version, ask again (rate-limited), decide again. */
  const showRestart = React.useCallback(() => {
    if (!rt) return
    showToast(t('update.ready'), 'ok', { action: { label: t('update.restart'), onPress: () => { void rt.android.complete() } }, duration: 20000 })
  }, [rt, t])
  React.useEffect(() => {
    if (!rt) return
    let last = AppState.currentState
    const sub = AppState.addEventListener('change', next => {
      const wasAway = last !== 'active'
      last = next
      if (next !== 'active') return
      /* Every return from the background; a brief 'inactive' (a system dialog) also lands here and is cheap. */
      void (async () => {
        await rt.android.resume()
        if (wasAway && rt.android.getDownload().phase === 'downloaded') showRestart()
        await rt.engine.foreground()
      })()
    })
    return () => sub.remove()
  }, [rt, showRestart])

  /* A busy action ended (or began): decide again. */
  React.useEffect(() => {
    if (!rt) return
    return subscribeBusy(() => { rt.engine.evaluate() })
  }, [rt])

  /* The API answered HTTP 426: check at once. */
  React.useEffect(() => {
    if (!rt) return
    setUpgradeHandler(min => { void rt.engine.onUpgradeRequired(min) })
    return () => setUpgradeHandler(null)
  }, [rt])

  /* A flexible download finished: "Update ready · Restart". */
  React.useEffect(() => {
    if (download.phase === 'downloaded') showRestart()
  }, [download.phase, showRestart])

  /* The reel pauses under a sheet or the force screen. */
  React.useEffect(() => {
    updateSheetOpen.set(ui.mode !== 'none')
    return () => updateSheetOpen.set(false)
  }, [ui.mode])

  /* Development only: the engine's decision in the log (never the install id). */
  React.useEffect(() => {
    if (__DEV__) console.log('[update] mode=%s reason=%s', ui.mode, ui.decision?.reason ?? '-')
  }, [ui.mode, ui.decision?.reason])

  /* Keep the last shown content while the sheet / screen animates out. */
  const last = React.useRef<{ decision: Decision; policy: VersionPolicy } | null>(null)
  if (ui.decision && ui.policy) last.current = { decision: ui.decision, policy: ui.policy }
  if (!rt) return null
  const shown = last.current
  return (
    <>
      {shown ? (
        <SoftSheet
          visible={ui.mode === 'soft'}
          policy={shown.policy}
          decision={shown.decision}
          canOpenStore={ui.canOpenStore}
          onLater={() => { rt.engine.later() }}
        />
      ) : null}
      {shown && ui.mode === 'force' ? <ForceScreen visible decision={shown.decision} canOpenStore={ui.canOpenStore} /> : null}
    </>
  )
}
