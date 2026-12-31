/* =========================================================
   AppealSheet: "Ask for a review" (docs/moderation/BRIEF.md 4.4, DESIGN.md 5).

   One appeal per decision. An optional note of up to 500 characters, then "Send". The answer is plain: sent, "you already
   asked" (409), "this one can't be reviewed" (404). The sheet shows a calm result instead of a long explanation.
   Sending is never blocked by a missing or failing server: an error says so and the person can try again.
   ========================================================= */
import React from 'react'
import { Keyboard, StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { AppSheet } from '@/shared/ui/AppSheet'
import { Button, Field, Text } from '@/shared/ui'
import { space } from '@/shared/theme/tokens'
import { APPEAL_NOTE_MAX, appealErrorKey, clampNote } from '../lib/decisions'
import { useTextmodText } from '../hooks/useTextmodText'
import type { AppealResult } from '../types'

export interface AppealSheetProps {
  visible: boolean
  decisionId: string | null
  onClose: () => void
  /** Called once the appeal was sent. */
  onSent?: (decisionId: string, result: AppealResult) => void
}

export function AppealSheet({ visible, decisionId, onClose, onSent }: AppealSheetProps) {
  const { t } = useTextmodText()
  const [note, setNote] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [sent, setSent] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (visible) {
      /* The composer that showed the refusal still holds the keyboard. A sheet that opens while it is up never hears a
         "keyboard shown" event, so it sits at the bottom of the screen UNDER the keyboard and cannot be seen. Put the
         keyboard away first; the sheet's own field brings it back (and lifts the sheet) when it is tapped. */
      Keyboard.dismiss()
      setNote(''); setSent(false); setError(null); setBusy(false)   // eslint-disable-line react-hooks/set-state-in-effect -- a fresh sheet each time it opens
    }
  }, [visible, decisionId])

  const send = async () => {
    if (!decisionId || busy) return
    setBusy(true)
    setError(null)
    try {
      const r: AppealResult = await (api as any).textmod.appeal({ decisionId, note })
      setSent(true)
      onSent?.(decisionId, r)
    } catch (e) {
      setError(t(appealErrorKey(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppSheet visible={visible} onClose={onClose} title={t('mod.appeal')} detents={['fit']} pauseHost={false} scrollable>
      <View style={styles.body}>
        {sent ? (
          <>
            <Text variant="callout" tone="secondary" align="ui" accessibilityRole="alert">{t('mod.appealSent')}</Text>
            <View style={styles.actions}>
              <Button label={t('mod.close')} onPress={onClose} variant="primary" size="lg" block />
            </View>
          </>
        ) : (
          <>
            <Field
              label={t('mod.appealNote')}
              value={note}
              onChangeText={v => setNote(clampNote(v))}
              multiline
              minHeight={96}
              maxLength={APPEAL_NOTE_MAX}
              error={error}
              editable={!busy}
            />
            <Text variant="caption" tone="muted" align="ui" style={styles.count}>
              {t('mod.appealCount', { used: Array.from(note).length, max: APPEAL_NOTE_MAX })}
            </Text>
            <View style={styles.actions}>
              <Button label={t('mod.appealSend')} onPress={() => { void send() }} variant="primary" size="lg" block loading={busy} disabled={!decisionId} />
            </View>
          </>
        )}
      </View>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  count: { marginTop: space.xs },
  actions: { marginTop: space.lg },
})
