/* =========================================================
   The force screen (docs/update/BRIEF.md 4.3): a full-screen layer
   above everything, including the tab bar, the sign-in stack and every
   open sheet (a Modal, so a sheet opened earlier cannot sit over it).

   No close: no X, no swipe, no scrim. Android back does nothing
   (onRequestClose is a no-op), and the iOS edge swipe has nothing to
   dismiss. The only ways on are Update, Check again and Help. It never
   deletes data, signs anyone out or hides Settings content.

   Reasons (decision.reason): below_min / scheduled_min -> "no longer
   supported"; blocked -> "a problem we fixed"; os_unsupported ->
   "needs a newer system", NO Update button; store_not_ready -> "being
   published", NO Update button. Our own words, never the server's.

   Offline: the cached policy still forces; the Update button says
   "Connect to the internet to update". Coming back to the foreground
   re-reads the installed version (the host does it).
   ========================================================= */
import React from 'react'
import { BackHandler, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import type { Decision } from '@nibras/update-core'
import { Button, Text } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import * as Linking from '@/shared/device/linking'
import { toast } from '@/shared/ui'
import { useOnline } from '../hooks/useOnline'
import { useStartUpdate, useUpdateRuntime } from '../hooks/useUpdate'
import { helpUrl } from '../lib/helpUrl'
import { useUpdateText } from '../lib/useUpdateText'
import type { UpdateKey } from '../lib/strings'

const REASON_KEY: Record<string, UpdateKey> = {
  below_min: 'update.reasonMin',
  scheduled_min: 'update.reasonMin',
  blocked: 'update.reasonBlocked',
  os_unsupported: 'update.reasonOs',
  store_not_ready: 'update.reasonStore',
}

export function ForceScreen({ visible, decision, canOpenStore }: { visible: boolean; decision: Decision; canOpenStore: boolean }) {
  /* Android back never reaches the screens underneath. */
  React.useEffect(() => {
    if (!visible || Platform.OS !== 'android') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true)
    return () => sub.remove()
  }, [visible])
  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => { /* Android back: nothing */ }}
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
    >
      <SafeAreaProvider>
        <ForceBody decision={decision} canOpenStore={canOpenStore} />
      </SafeAreaProvider>
    </Modal>
  )
}

function ForceBody({ decision, canOpenStore }: { decision: Decision; canOpenStore: boolean }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { t: tx } = useUpdateText()
  const rt = useUpdateRuntime()
  const online = useOnline()
  const { start, opening } = useStartUpdate()
  const [checking, setChecking] = React.useState(false)

  const reason = tx(REASON_KEY[decision.reason] ?? 'update.reasonMin')
  const canTap = decision.canUpdate && canOpenStore
  const checkAgain = async () => {
    if (!rt || checking) return
    setChecking(true)
    try {
      const r = await rt.engine.manualCheck()
      if (r.kind === 'failed') toast.error(tx('update.checkFailed'))
    } finally { setChecking(false) }
  }
  const openHelp = async () => {
    const url = helpUrl()
    if (!url) { toast.error(tx('update.storeFail')); return }
    try { await Linking.openURL(url) } catch { toast.error(tx('update.storeFail')) }
  }

  return (
    <View
      style={[styles.root, { backgroundColor: t.colors.bg }]}
      accessibilityViewIsModal
      accessible={false}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.column}>
          <Image source={require('../../../../assets/images/icon.png')} style={styles.logo} contentFit="contain" accessibilityLabel={tx('update.logo')} />
          <Text variant="title2" serif weight="600" align="ui" accessibilityRole="header" style={styles.title}>{tx('update.titleForce')}</Text>
          <Text variant="body" tone="secondary" align="ui">{reason}</Text>
          {!canOpenStore && decision.canUpdate ? <Text variant="callout" tone="muted" align="ui" style={styles.extra}>{tx('update.storeFail')}</Text> : null}

          <View style={styles.actions}>
            {canTap ? (
              <Button
                label={!online ? tx('update.offline') : opening ? tx('update.opening') : tx('update.cta')}
                onPress={() => { void start('force') }}
                variant="primary"
                size="lg"
                block
                disabled={!online}
                loading={opening}
                style={styles.primary}
              />
            ) : null}
            <Button label={checking ? tx('update.checking') : tx('update.checkAgain')} onPress={() => { void checkAgain() }} variant="ghost" size="lg" block loading={checking} />
            <Button label={tx('update.help')} onPress={() => { void openHelp() }} variant="ghost" size="lg" block />
          </View>
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.xl },
  column: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  logo: { width: 72, height: 72, marginBottom: space.xl },
  title: { marginBottom: space.sm },
  extra: { marginTop: space.sm },
  actions: { marginTop: space.xl, gap: space.sm },
  primary: { minHeight: 52 },
})
