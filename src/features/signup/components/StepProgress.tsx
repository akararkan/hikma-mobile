/* "Step 3 of 11": one segment per step of the whole flow (steps 7 to 11 are built later; the total is already right). */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Text } from '@/shared/ui'
import { useSignupText } from '../lib/useSignupText'

export function StepProgress({ n, total }: { n: number; total: number }) {
  const t = useTheme()
  const { t: tr } = useSignupText()
  return (
    /* `accessible` is what makes the label a real element on iOS. One element, one sentence: "Create account, step 3 of 11". */
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={tr('signup.progress.a11y', { n, total })}
      accessibilityValue={{ min: 1, max: total, now: n }}
      style={styles.wrap}
    >
      <View style={styles.segments}>
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={[styles.segment, { backgroundColor: i < n ? t.colors.accent : t.colors.border, borderRadius: t.radius.xs }]}
          />
        ))}
      </View>
      <Text variant="caption" tone="muted" align="center" caps={false}>{tr('signup.progress', { n, total })}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.xs2, minWidth: 0 },
  segments: { flexDirection: 'row', gap: space.xxs + 1 },
  segment: { width: 16, height: 4 },
})
