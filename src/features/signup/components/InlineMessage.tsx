/* A line under a control: an icon and a sentence, announced the moment it appears. `tone` danger for a refusal, muted for a hint. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, type IconName } from '@/shared/ui'

export function InlineMessage({ text, tone = 'danger', icon }: { text: string; tone?: 'danger' | 'muted' | 'success'; icon?: IconName }) {
  const t = useTheme()
  const color = tone === 'danger' ? t.colors.danger : tone === 'success' ? t.colors.success : t.colors.textMuted
  const glyph: IconName = icon ?? (tone === 'danger' ? 'error' : tone === 'success' ? 'success' : 'info')
  return (
    <View style={styles.row} accessibilityLiveRegion={tone === 'danger' ? 'assertive' : 'polite'}>
      <Icon name={glyph} size={14} color={color} style={styles.icon} />
      <Text variant="footnote" tone={tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'muted'} align="ui" style={styles.text}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs2 },
  icon: { marginTop: space.xxs },
  text: { flex: 1 },
})
