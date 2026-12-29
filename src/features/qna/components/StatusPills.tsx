/* =========================================================
   The question's badge set, in one place so the feed card, the
   hero and the settings screen can never disagree about what
   "locked" or "capped" looks like. (No "Resolved": there is no
   accepted answer in the product.)
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { Chip } from '@/shared/ui'
import type { QuestionView } from '@/features/qna/components/types'
import { space } from '@/shared/theme/tokens'

export function StatusPills({ question, size = 'sm' }: { question: QuestionView; size?: 'sm' | 'md' }) {
  const { t: tr } = useTranslation()
  const pills: React.ReactNode[] = []

  if (question.answersLocked) pills.push(<Chip key="locked" label={tr('qna.locked')} icon="lock" tone="neutral" size={size} />)
  if (question.status === 'CLOSED') pills.push(<Chip key="closed" label={tr('qna.closed')} tone="neutral" size={size} />)
  if (question.status === 'ARCHIVED') pills.push(<Chip key="archived" label={tr('qna.archived')} icon="archive" tone="neutral" size={size} />)
  /* A cap does not move the status, so this pill is the only place a reader
     learns the question is filling up. */
  if (question.maxAnswers != null) {
    pills.push(
      <Chip
        key="cap"
        label={tr('qna.answersCap', { answers: question.answers, max: question.maxAnswers })}
        tone="warning"
        size={size}
      />,
    )
  }

  if (!pills.length) return null
  return <View style={styles.row}>{pills}</View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs2 },
})
