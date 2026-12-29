/* =========================================================
   The care card (docs/moderation/BRIEF.md 4.7): a gentle card to the AUTHOR after a post the server flagged as
   self-harm related (`supportCard: true`). Never a block, a hold, a strike or a warning; the text is not hidden and
   nobody else sees anything.

   SHIPS OFF: it renders only when the server's app config says `supportCardEnabled: true` (lib/supportFlag), because
   the support page does not exist yet (owner decision D9). "See support options" opens `supportUrl` from the same
   config (https only); with no URL the card has only "Not now". No phone number or service is written in the app.
   ========================================================= */
import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { AppSheet } from '@/shared/ui/AppSheet'
import { Button, Icon, Text } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useTextmodText } from '../hooks/useTextmodText'

export function SupportCard({ visible, url, onClose }: { visible: boolean; url: string | null; onClose: () => void }) {
  const { t } = useTextmodText()
  const th = useTheme()
  const open = () => {
    onClose()
    if (url) void Linking.openURL(url).catch(() => { /* no browser: the card is already closed */ })
  }
  return (
    <AppSheet visible={visible} onClose={onClose} title={t('mod.supportTitle')} detents={['fit']} pauseHost={false} scrollable>
      <View style={styles.body}>
        <View style={[styles.glyph, { backgroundColor: th.colors.accentSoft }]}>
          <Icon name="heart" size={24} color={th.colors.accentText} />
        </View>
        <Text variant="callout" tone="secondary" align="ui" style={styles.text}>{t('mod.supportBody')}</Text>
        <View style={styles.actions}>
          {url ? <Button label={t('mod.supportCta')} onPress={open} variant="primary" size="lg" block /> : null}
          <Button label={t('mod.supportLater')} onPress={onClose} variant={url ? 'ghost' : 'secondary'} size="lg" block />
        </View>
      </View>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  glyph: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  text: { marginTop: space.md },
  actions: { marginTop: space.lg, gap: space.sm },
})
