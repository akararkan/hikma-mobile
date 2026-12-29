/* =========================================================
   Settings > Safety > Your recent decisions (docs/moderation/DESIGN.md 5, BRIEF 4.4).

   The last 30 days of what was hidden behind a warning, held, or not posted, WITHOUT the text (the server never
   sends it). Each row says what kind of text it was, what happened, when, and, when the server allows it,
   "Ask for a review". After an appeal the row shows the plain answer ("We looked again and restored it" / "our decision
   stays" / "A person is taking a look"). Never a reason, a word, a score or a language.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { fmtDate } from '@/features/moderation/components'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { Button, EmptyState, Header, Screen, ScreenScroll, Skeleton, Text } from '@/shared/ui'
import { AppealSheet } from '../components/AppealSheet'
import { appealLineKey, actionKey, canAppeal, surfaceKey } from '../lib/decisions'
import { useDecisions } from '../hooks/useDecisions'
import { useTextmodText } from '../hooks/useTextmodText'
import type { DecisionRow } from '../types'

export default function DecisionsScreen() {
  const { t } = useTextmodText()
  const th = useTheme()
  const list = useDecisions()
  const [appealing, setAppealing] = React.useState<string | null>(null)
  const [checking, setChecking] = React.useState<string | null>(null)

  const checkAnswer = async (d: DecisionRow) => {
    if (!d.appealId || checking) return
    setChecking(d.decisionId)
    try {
      const a = await (api as any).textmod.appealStatus(d.appealId)
      list.patch(d.decisionId, { appealStatus: a.status })
    } catch { /* leave the row as it is: the answer is still coming */ } finally { setChecking(null) }
  }

  return (
    <Screen background="sunken">
      <Header back title={t('mod.decisionsTitle')} />
      <ScreenScroll>
        <Text variant="callout" tone="secondary" align="ui" style={styles.intro}>{t('mod.decisionsIntro')}</Text>

        {list.loading && !list.items.length ? (
          <View style={styles.skeletons}>
            {Array.from({ length: 3 }, (_, i) => (
              <View key={i} style={{ gap: space.sm }}>
                <Skeleton width="45%" height={14} />
                <Skeleton width="70%" height={12} />
              </View>
            ))}
          </View>
        ) : list.failed && !list.items.length ? (
          <EmptyState icon="shield" title={t('mod.decisionsFailed')} actionLabel={t('mod.retry')} onAction={list.reload} />
        ) : !list.items.length ? (
          <EmptyState icon="checkCircle" title={t('mod.decisionsEmpty')} />
        ) : (
          <View style={styles.rows}>
            {list.items.map(d => {
              const line = appealLineKey(d.appealStatus)
              return (
                <View
                  key={d.decisionId}
                  accessible
                  accessibilityLabel={`${t(surfaceKey(d.surface))}. ${t(actionKey(d.action))}. ${fmtDate(d.createdAt)}${line ? `. ${t(line)}` : ''}`}
                  style={[styles.row, { backgroundColor: th.colors.surface, borderColor: th.colors.borderFaint }]}
                >
                  <Text variant="bodyStrong" align="ui">{t(surfaceKey(d.surface))}</Text>
                  <Text variant="callout" tone="secondary" align="ui">{t(actionKey(d.action))}</Text>
                  <Text variant="footnote" tone="muted" align="ui" style={{ marginTop: space.xxs }}>{fmtDate(d.createdAt)}</Text>
                  {line ? <Text variant="callout" align="ui" style={{ marginTop: space.sm }}>{t(line)}</Text> : null}
                  <View style={styles.actions}>
                    {canAppeal(d) ? (
                      <Button label={t('mod.appeal')} onPress={() => setAppealing(d.decisionId)} variant="tinted" size="lg" block />
                    ) : null}
                    {d.appealStatus === 'open' && d.appealId ? (
                      <Button label={t('mod.appealCheck')} onPress={() => { void checkAnswer(d) }} variant="ghost" size="lg" block loading={checking === d.decisionId} />
                    ) : null}
                  </View>
                </View>
              )
            })}
            {list.hasMore ? <Button label={t('mod.more')} onPress={list.loadMore} variant="secondary" size="lg" block loading={list.loading} /> : null}
          </View>
        )}
      </ScreenScroll>
      <AppealSheet
        visible={!!appealing}
        decisionId={appealing}
        onClose={() => setAppealing(null)}
        onSent={(id, r) => list.patch(id, { appealStatus: r.status, appealId: r.appealId || null })}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: space.lg, paddingTop: space.md },
  skeletons: { padding: space.lg, gap: space.lg },
  rows: { padding: space.lg, gap: space.sm },
  row: { padding: space.md2, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, gap: space.xxs },
  actions: { marginTop: space.sm, gap: space.xs },
})
