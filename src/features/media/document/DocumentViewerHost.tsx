/* =========================================================
   DocumentViewerHost — the full-screen document reader, mounted once in the
   app shell (see documentViewerBus). A page-coloured sheet: Close, the file
   name and type, and "Open outside Nibras" (Save to Files, another app).
   ========================================================= */
import React from 'react'
import { Modal, Platform, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Linking from '@/shared/device/linking'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { formatBytes } from '@/shared/lib/format'
import { IconButton, Text, toast } from '@/shared/ui'
import { closeDocument, useDocumentRequest } from './documentViewerBus'
import { DocumentView } from './DocumentView'
import { docKindOf, docLabel } from './documentKind'

/* English only for now (owner, 2026-12-26). */
const TEXT = { close: 'Close', outside: 'Open outside Nibras' }

export function DocumentViewerHost() {
  const req = useDocumentRequest()
  const t = useTheme()
  const c = t.colors
  const insets = useSafeAreaInsets()

  const openOutside = React.useCallback(async () => {
    if (!req) return
    try { await Linking.openURL(req.url) } catch { toast.error('Could not open the file.') }
  }, [req])

  const sub = req ? [docLabel(docKindOf(req)), formatBytes(req.size ?? null, { zero: '' })].filter(Boolean).join(' · ') : ''

  return (
    <Modal
      visible={!!req}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'fullScreen' : undefined}
      onRequestClose={closeDocument}
      statusBarTranslucent
    >
      {req ? (
        <View style={[styles.fill, { backgroundColor: c.bg }]}>
          <View style={[styles.bar, { paddingTop: insets.top + space.xs, borderBottomColor: c.separator, backgroundColor: c.bg }]}>
            <IconButton name="close" onPress={closeDocument} accessibilityLabel={TEXT.close} size={22} />
            <View style={styles.titles}>
              <Text variant="subhead" weight="600" align="center" numberOfLines={1}>{req.name}</Text>
              {sub ? <Text variant="caption" tone="muted" align="center" numberOfLines={1}>{sub}</Text> : null}
            </View>
            <IconButton name="external" onPress={() => { void openOutside() }} accessibilityLabel={TEXT.outside} size={20} />
          </View>
          <View style={[styles.fill, { paddingBottom: insets.bottom }]}>
            <DocumentView key={req.key} url={req.url} name={req.name} mime={req.mime} size={req.size} onOpenOutside={() => { void openOutside() }} />
          </View>
        </View>
      ) : null}
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs,
    paddingHorizontal: space.sm, paddingBottom: space.xs, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titles: { flex: 1, alignItems: 'center', paddingHorizontal: space.xs },
})
