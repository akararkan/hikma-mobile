/* "Ask for a review" under a block (docs/moderation/BRIEF.md 4.4): a link-style 48 dp button that opens the appeal
   sheet for that decision. Only drawn when the server said the decision is appealable. */
import React from 'react'
import { StyleSheet } from 'react-native'
import { Text, Touchable } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useTextmodText } from '../hooks/useTextmodText'
import { AppealSheet } from './AppealSheet'

export function AskForReview({ decisionId }: { decisionId: string }) {
  const { t } = useTextmodText()
  const c = useTheme().colors
  const [open, setOpen] = React.useState(false)
  const [sent, setSent] = React.useState(false)
  if (sent) return <Text variant="footnote" tone="muted" align="ui" style={styles.sent}>{t('mod.appealSent')}</Text>
  return (
    <>
      <Touchable
        onPress={() => setOpen(true)}
        feedback="dim"
        accessibilityRole="button"
        accessibilityLabel={t('mod.appeal')}
        style={styles.btn}
      >
        <Text variant="footnote" weight="600" align="ui" style={{ color: c.accentText }}>{t('mod.appeal')}</Text>
      </Touchable>
      <AppealSheet visible={open} decisionId={decisionId} onClose={() => setOpen(false)} onSent={() => setSent(true)} />
    </>
  )
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: space.xs },
  sent: { paddingVertical: space.sm },
})
