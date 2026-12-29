/* Sign-out with uploads still going: finish first, or cancel them (spec §8 #17). An upload is never sent under a
   different account — a job only runs for the account that created it — so the honest choice is this prompt. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { space } from '@/shared/theme/tokens'
import { AppSheet, Button, Text } from '@/shared/ui'
import { publishQueue } from '../services/publishQueue'
import { useAccountId } from './usePublishQueue'

export function useSignOutUploadGuard(): { check: (proceed: () => void) => boolean; node: React.ReactNode } {
  const { t: tr } = useTranslation()
  const accountId = useAccountId()
  const [open, setOpen] = React.useState(false)
  const proceedRef = React.useRef<(() => void) | null>(null)

  const check = React.useCallback((proceed: () => void) => {
    if (!accountId || publishQueue.pendingFor(accountId).length === 0) return false
    proceedRef.current = proceed
    setOpen(true)
    return true
  }, [accountId])

  const node = (
    <AppSheet visible={open} onClose={() => setOpen(false)} title={tr('job.signOut.title')} detents={['fit']} modal>
      <View style={styles.pad}>
        <Text variant="body" tone="secondary">{tr('job.signOut.body')}</Text>
        <View style={styles.buttons}>
          <Button label={tr('job.signOut.finish')} variant="primary" block onPress={() => setOpen(false)} />
          <Button
            label={tr('job.signOut.discard')} variant="danger" block
            onPress={() => { if (accountId) publishQueue.cancelAll(accountId); setOpen(false); proceedRef.current?.() }}
          />
        </View>
      </View>
    </AppSheet>
  )
  return { check, node }
}

const styles = StyleSheet.create({ pad: { padding: space.lg, gap: space.md }, buttons: { gap: space.sm } })
