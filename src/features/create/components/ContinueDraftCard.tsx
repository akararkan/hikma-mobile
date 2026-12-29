/* "Continue your draft" — offered once per launch when an unfinished flow was saved (spec §3.4 rule 3). */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable } from '@/shared/ui'
import { flow } from '../services/flow'
import { useAccountId } from '../hooks/usePublishQueue'
import { useDrafts, useFlow } from '../hooks/useFlow'
import { routeFor } from '../lib/steps.ts'

let dismissedThisLaunch = false

export function ContinueDraftCard() {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const accountId = useAccountId()
  const drafts = useDrafts()
  const active = useFlow()
  const [gone, setGone] = React.useState(dismissedThisLaunch)
  const draft = drafts[0]
  if (!draft || gone || active.kind || !accountId) return null

  const open = async () => {
    if (await flow.resume(accountId, draft.id)) router.push(routeFor(draft.kind, flow.get().step || 'pick') as never)
  }
  return (
    <View style={[styles.card, setback(t.shape.card), { backgroundColor: c.accentSoft, borderColor: c.border }]}>
      <Touchable onPress={() => { void open() }} feedback="tint" haptic="light" noAutoHitSlop accessibilityRole="button" accessibilityLabel={`${tr('create.continueDraft')}. ${tr('create.continueDraftBody')}`} style={styles.main}>
        <Icon name="history" size={20} color={c.accentText} />
        <View style={styles.flex}>
          <Text variant="subhead">{tr('create.continueDraft')}</Text>
          <Text variant="footnote" tone="muted" numberOfLines={1}>{draft.data.caption.trim() || tr('create.continueDraftBody')}</Text>
        </View>
      </Touchable>
      <Touchable onPress={() => { dismissedThisLaunch = true; setGone(true) }} feedback="tint" accessibilityRole="button" accessibilityLabel={tr('create.close')} style={styles.x}>
        <Icon name="close" size={18} color={c.textMuted} />
      </Touchable>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', marginHorizontal: space.md, marginTop: space.sm, borderWidth: StyleSheet.hairlineWidth },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm },
  flex: { flex: 1, minWidth: 0 },
  x: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
