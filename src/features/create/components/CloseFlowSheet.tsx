/* Close (X) at any step: Save draft / Discard / Keep editing (spec §3.4). Nothing chosen → closes without asking. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { space } from '@/shared/theme/tokens'
import { AppSheet, Button, Text, toast } from '@/shared/ui'
import { flow } from '../services/flow'

export function CloseFlowSheet({ visible, onClose, onLeave }: { visible: boolean; onClose: () => void; onLeave: () => void }) {
  const { t: tr } = useTranslation()
  return (
    <AppSheet visible={visible} onClose={onClose} title={tr('create.leaveTitle')} detents={['fit']} modal>
      <View style={styles.pad}>
        <Text variant="body" tone="secondary">{tr('create.leaveBody')}</Text>
        <View style={styles.buttons}>
          <Button label={tr('create.saveDraft')} variant="primary" block onPress={() => { flow.saveAndClose(); toast.ok(tr('create.draftSaved')); onClose(); onLeave() }} />
          <Button label={tr('create.discard')} variant="danger" block onPress={() => { flow.discard(); onClose(); onLeave() }} />
          <Button label={tr('create.keepEditing')} variant="ghost" block onPress={onClose} />
        </View>
      </View>
    </AppSheet>
  )
}

const styles = StyleSheet.create({ pad: { padding: space.lg, gap: space.md }, buttons: { gap: space.sm } })
