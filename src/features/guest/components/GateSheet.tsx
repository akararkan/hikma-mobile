/* =========================================================
   The gate sheet (docs/guest/BRIEF.md 4.4).

   The app's normal bottom sheet. It never navigates and never
   redirects to a login page: the screen behind it keeps its place.
   Content: the line for the action, the one-line "why", then
   Create account (primary), Log in and Not now. Buttons are 48 pt
   tall, everything wraps at 200% text, layout uses start/end.
   Close = Not now, Back, tap outside (the sheet component).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { AppSheet, Button, Text } from '@/shared/ui'
import { SquareCorners } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import type { GuestKey } from '../lib/strings'
import { useGuestText } from '../lib/useGuestText'
import { useOverlayHold } from '../hooks/useGateState'
import { useBusy } from '@/shared/update/useBusy'

export interface GateSheetProps {
  visible: boolean
  /** The key of the one-line message (gate.like, gate.follow, ... gate.nudge). */
  copy: GuestKey
  onSignup: () => void
  onLogin: () => void
  /** "Not now", Back, tap outside. */
  onLater: () => void
  /** The report gate only: "Report without an account" (opens the web form). Absent for every other gate. */
  onReportWithout?: () => void
}

export function GateSheet({ visible, copy, onSignup, onLogin, onLater, onReportWithout }: GateSheetProps) {
  const { t } = useGuestText()
  useOverlayHold(visible)
  useBusy('guest_signup', visible)   // the sign-up sheet is open: no update prompt over it (docs/update/BRIEF.md 4.8)
  return (
    <SquareCorners>
      <AppSheet visible={visible} onClose={onLater} title={t(copy)} hideTitle detents={['fit']}>
        <View style={styles.body}>
          <Text variant="title3" serif weight="700" align="ui" accessibilityRole="header">{t(copy)}</Text>
          <Text variant="callout" tone="secondary" align="ui" style={styles.sub}>{t('gate.title.sub')}</Text>
          <View style={styles.actions}>
            <Button label={t('gate.cta.signup')} onPress={onSignup} variant="primary" size="lg" block />
            <Button label={t('gate.cta.login')} onPress={onLogin} variant="secondary" size="lg" block />
            <Button label={t('gate.cta.later')} onPress={onLater} variant="ghost" size="lg" block />
            {onReportWithout ? (
              <Text variant="callout" weight="600" underline align="center" accessibilityRole="link" onPress={onReportWithout} style={styles.alt}>{t('gate.reportAlt')}</Text>
            ) : null}
          </View>
        </View>
      </AppSheet>
    </SquareCorners>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.lg, gap: space.xs },
  sub: { marginBottom: space.md },
  actions: { gap: space.sm },
  alt: { minHeight: 48, textAlignVertical: 'center', paddingVertical: space.sm },
})
