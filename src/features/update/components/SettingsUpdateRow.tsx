/* =========================================================
   The quiet nudge (docs/update/BRIEF.md 4.4): the top row of
   Settings, "Update available · Version 2.1.0", with a small dot in
   the app's accent colour (not yellow, not red). Tap opens the same
   card as the sheet with Update, Skip this version and Later.

   Shown only for level `nudge`. The row stays until the app is updated
   or the version is skipped; Later hides it for 1 day, then 3, then 7.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { AppSheet, ListRow, RowGroup } from '@/shared/ui'
import { SquareCorners, useTheme } from '@/shared/theme/ThemeProvider'
import { useUpdateRuntime, useUpdateUi } from '../hooks/useUpdate'
import { useUpdateText } from '../lib/useUpdateText'
import { UpdateCard } from './UpdateCard'

export function SettingsUpdateRow() {
  const t = useTheme()
  const { t: tx } = useUpdateText()
  const rt = useUpdateRuntime()
  const ui = useUpdateUi()
  const [open, setOpen] = React.useState(false)
  const nudge = ui.nudge
  const policy = ui.policy
  if (!rt || !nudge || !policy) return null

  const close = () => setOpen(false)
  return (
    <>
      <RowGroup>
        <ListRow
          title={tx('update.settingsRow', { version: policy.latest })}
          icon="upload"
          iconTone="accent"
          accessory={{ kind: 'custom', node: <View style={[styles.dot, { backgroundColor: t.colors.accent }]} accessibilityElementsHidden importantForAccessibility="no" /> }}
          onPress={() => setOpen(true)}
        />
      </RowGroup>
      <SquareCorners>
        <AppSheet visible={open} onClose={close} title={tx('update.title')} hideTitle detents={['fit']} scrollable>
          <UpdateCard
            policy={policy}
            decision={nudge}
            variant="nudge"
            canOpenStore={ui.canOpenStore}
            onLater={() => { close(); rt.engine.laterFor(nudge) }}
            onSkip={() => { close(); rt.engine.skip(nudge) }}
          />
        </AppSheet>
      </SquareCorners>
    </>
  )
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5 },
})
