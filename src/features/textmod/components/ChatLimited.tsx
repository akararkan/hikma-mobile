/* =========================================================
   Chat pieces for text moderation v2 (docs/moderation/BRIEF.md 4.6). A chat message is never blocked or held.

     ChatLimitedCover : what the RECIPIENT sees instead of a limited message's words: a placeholder panel
                        "This may be hurtful." with Show. The words are not in the tree until Show.
     ChatNudgeHint    : one quiet line under the SENDER's own message, "That may have sounded hurtful." No colour
                        alarm, no button, no count. Shown only when the send answer carried hint 'mod.nudgeSent'.
   The panel is a placeholder, not a blur: expo-blur is not installed (no new dependency without the owner).
   Round, 48 dp target, start/end only, no yellow. The caller decides when to draw them (see lib/limited.chatBubbleView).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Icon, Text, Touchable } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useTextmodText } from '../hooks/useTextmodText'

export function ChatLimitedCover({ onShow, color, mutedColor }: { onShow: () => void; color: string; mutedColor: string }) {
  const { t } = useTextmodText()
  const c = useTheme().colors
  return (
    <View style={styles.cover} accessible accessibilityLabel={t('mod.limitedReader')}>
      <Icon name="eyeOff" size={16} color={mutedColor} />
      <Text variant="callout" align="ui" color={color} style={styles.flex}>{t('mod.limitedReader')}</Text>
      <Touchable
        onPress={onShow}
        feedback="dim"
        accessibilityRole="button"
        accessibilityLabel={t('mod.showHidden')}
        style={styles.show}
      >
        <Text variant="callout" weight="600" align="ui" style={{ color: c.accentText }}>{t('mod.show')}</Text>
      </Touchable>
    </View>
  )
}

export function ChatNudgeHint() {
  const { t } = useTextmodText()
  return (
    <Text variant="micro" tone="muted" align="ui" style={styles.hint} accessibilityLiveRegion="polite">
      {t('mod.nudgeSent')}
    </Text>
  )
}

const styles = StyleSheet.create({
  cover: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 },
  flex: { flex: 1 },
  show: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.sm },
  hint: { paddingHorizontal: space.sm, paddingTop: space.xxs },
})
