/* =========================================================
   StepFrame — the frame around each create step: a header with
   Back / Close, the step indicator (it mirrors in RTL because it
   is a plain flex row), the content, and a primary footer that
   rides above the keyboard. The centred column keeps tablets
   from stretching controls across a wide screen (§3.4 #8).
   ========================================================= */
import React from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Header, Screen, Text } from '@/shared/ui'
import { useDiscardGuard } from '@/shared/hooks/useDiscardGuard'
import { flow } from '../services/flow'
import { useFlow } from '../hooks/useFlow'
import { isEmptyDraft } from '../lib/drafts.ts'
import { stepInfo } from '../lib/steps.ts'
import type { DraftKind } from '../lib/drafts.ts'
import { CloseFlowSheet } from './CloseFlowSheet'

const MAX_COLUMN = 640

export interface StepFrameProps {
  kind: DraftKind
  step: string
  title: string
  children: React.ReactNode
  /** Primary action in the footer. */
  primary?: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean }
  /** Why the primary action is disabled — shown as TEXT, never just a greyed button (§3.6). */
  reason?: string | null
  /** Header actions (e.g. "Write text only"). */
  secondary?: React.ReactNode
  /** Where Back goes; default router.back(). */
  onBack?: () => void
}

export function StepFrame({ kind, step, title, children, primary, reason, secondary, onBack }: StepFrameProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const f = useFlow()
  const [closing, setClosing] = React.useState(false)
  const { index, total } = stepInfo(kind, step)
  const column = Math.min(width, MAX_COLUMN)

  const leave = () => { if (router.canGoBack()) router.dismissAll?.(); else router.replace('/' as never) }
  const requestClose = () => { if (flow.isEmpty()) { flow.reset(); leave() } else setClosing(true) }
  /* Hardware back goes through the same Close sheet — and only when there is something worth saving. */
  useDiscardGuard(!isEmptyDraft(f.data), () => setClosing(true))

  return (
    <Screen edges={['top']}>
      <Header
        title={title} back={onBack ?? true} closeButton={false}
        actions={[{ icon: 'close', label: tr('create.close'), onPress: requestClose }]}
        below={(
          <View style={styles.indicator} accessible accessibilityLabel={tr('create.step', { index, total })}>
            {Array.from({ length: total }).map((_, i) => (
              <View key={i} style={[styles.dot, { backgroundColor: i < index ? c.accent : c.border, flex: i + 1 === index ? 2 : 1 }]} />
            ))}
            <Text variant="footnote" tone="muted" style={styles.stepText}>{tr('create.step', { index, total })}</Text>
          </View>
        )}
      />
      <View style={[styles.body, { width: column, alignSelf: 'center' }]}>{children}</View>
      {primary || secondary ? (
        <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
          <View style={[styles.footer, { width: column, alignSelf: 'center', paddingBottom: Math.max(insets.bottom, space.sm), backgroundColor: c.bg, borderTopColor: c.separator }]}>
            {reason ? <Text variant="footnote" tone="muted" style={styles.reason} accessibilityLiveRegion="polite">{reason}</Text> : null}
            <View style={styles.footerRow}>
              {secondary}
              {primary ? <Button label={primary.label} variant="primary" onPress={primary.onPress} disabled={primary.disabled} loading={primary.loading} style={styles.primary} /> : null}
            </View>
          </View>
        </KeyboardStickyView>
      ) : null}
      <CloseFlowSheet visible={closing} onClose={() => setClosing(false)} onLeave={leave} />
    </Screen>
  )
}

const styles = StyleSheet.create({
  indicator: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, paddingBottom: space.xs2 },
  dot: { height: 3, borderRadius: 2 },
  stepText: { marginStart: space.sm },
  body: { flex: 1 },
  footer: { paddingHorizontal: space.md, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, gap: space.xs2 },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  reason: { textAlign: 'center' },
  primary: { flex: 1 },
})
