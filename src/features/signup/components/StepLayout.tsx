/* One step's body: a title, one line under it, the content, and a footer that rides the keyboard. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { ScreenFooter, Text } from '@/shared/ui'

export function StepLayout({ title, subtitle, children, footer }: {
  title: string
  subtitle?: string
  children?: React.ReactNode
  footer?: React.ReactNode
}) {
  const t = useTheme()
  return (
    <View style={[styles.fill, { backgroundColor: t.colors.bg }]}>
      <KeyboardAwareScrollView
        style={styles.fill}
        contentContainerStyle={styles.content}
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.column}>
          <Text variant="title1" align="ui" accessibilityRole="header">{title}</Text>
          {subtitle ? <Text variant="callout" tone="muted" align="ui" style={styles.subtitle}>{subtitle}</Text> : null}
          <View style={styles.body}>{children}</View>
        </View>
      </KeyboardAwareScrollView>
      {footer ? (
        <ScreenFooter rideKeyboard background={t.colors.bg}>
          <View style={[styles.column, styles.footer]}>{footer}</View>
        </ScreenFooter>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingBottom: space.xxl },
  column: { width: '100%', maxWidth: 420, alignSelf: 'center', paddingHorizontal: space.xxl },
  subtitle: { marginTop: space.xs2 },
  body: { marginTop: space.xxl, gap: space.md },
  footer: { paddingTop: space.sm, paddingBottom: space.md },
})
