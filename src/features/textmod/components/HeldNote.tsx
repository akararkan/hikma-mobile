/* =========================================================
   HeldNote: what the author sees when a write was HELD (`held: true`, docs/moderation/DESIGN.md 3):
   the "Under review" marker and the sentence "We are checking this. It will appear if it follows our rules."
   Only the author ever sees it; the held item is not shown to anybody else and is not inserted as a published row.
   No yellow: the app's `warning` tokens (slate indigo). The marker is a round chip.
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Icon, Text } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { useTextmodText } from '../hooks/useTextmodText'

export function UnderReviewChip({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTextmodText()
  const c = useTheme().colors
  return (
    <View
      accessible
      accessibilityLabel={t('mod.underReview')}
      style={[styles.chip, { backgroundColor: c.warningSoft }, style]}
    >
      <Icon name="hourglass" size={13} color={c.warningText} />
      <Text variant="caption" weight="600" align="ui" style={{ color: c.warningText }}>{t('mod.underReview')}</Text>
    </View>
  )
}

export function HeldNote({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTextmodText()
  const c = useTheme().colors
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.note, { backgroundColor: c.warningSoft, borderStartColor: c.warning }, style]}
    >
      <UnderReviewChip style={{ backgroundColor: 'transparent', paddingHorizontal: 0 }} />
      <Text variant="callout" tone="secondary" align="ui">{t('mod.hold')}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, alignSelf: 'flex-start', paddingHorizontal: space.sm2, minHeight: 24, borderRadius: radius.pill },
  note: { gap: space.xxs, paddingHorizontal: space.md, paddingVertical: space.sm, borderStartWidth: 3, borderRadius: radius.xs },
})
