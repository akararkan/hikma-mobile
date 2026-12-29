/* =========================================================
   The soft sheet (docs/update/BRIEF.md 4.2): the app's own bottom
   sheet (AppSheet) with the update card. Later, swipe down, scrim tap
   and Android back are ALL "Later" (afterLater, then close). The
   sheet's own open/close motion follows reduce motion (AppSheet).
   Square corners on mobile (SquareCorners); buttons keep their radius.
   ========================================================= */
import React from 'react'
import type { Decision, VersionPolicy } from '@nibras/update-core'
import { AppSheet } from '@/shared/ui'
import { SquareCorners } from '@/shared/theme/ThemeProvider'
import { UpdateCard } from './UpdateCard'
import { useUpdateText } from '../lib/useUpdateText'

export function SoftSheet({ visible, policy, decision, canOpenStore, onLater }: {
  visible: boolean
  policy: VersionPolicy
  decision: Decision
  canOpenStore: boolean
  onLater: () => void
}) {
  const { t } = useUpdateText()
  return (
    <SquareCorners>
      <AppSheet visible={visible} onClose={onLater} title={t('update.title')} hideTitle detents={['fit']} scrollable>
        <UpdateCard policy={policy} decision={decision} variant="soft" canOpenStore={canOpenStore} onLater={onLater} />
      </AppSheet>
    </SquareCorners>
  )
}
