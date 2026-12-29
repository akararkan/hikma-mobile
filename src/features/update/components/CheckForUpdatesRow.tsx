/* =========================================================
   "Check for updates" (docs/update/BRIEF.md 4.4), a row for About.

   Runs the `manual` check (no minimum gap) and answers one of four
   ways:
     up to date                 a short message ("You have the latest version")
     update found               the card, even if it was snoozed or skipped, because the person asked
     found while snoozed        the same card (the check ignores Later, Skip and the rollout)
     the fetch failed           "Could not check. Try again later."
   A forced update takes over with the force screen instead.
   ========================================================= */
import React from 'react'
import type { Decision, VersionPolicy } from '@nibras/update-core'
import { AppSheet, ListRow, toast } from '@/shared/ui'
import { SquareCorners } from '@/shared/theme/ThemeProvider'
import { useUpdateRuntime, useUpdateUi } from '../hooks/useUpdate'
import { useUpdateText } from '../lib/useUpdateText'
import { UpdateCard } from './UpdateCard'

export function CheckForUpdatesRow() {
  const { t } = useUpdateText()
  const rt = useUpdateRuntime()
  const ui = useUpdateUi()
  const [checking, setChecking] = React.useState(false)
  const [found, setFound] = React.useState<{ decision: Decision; policy: VersionPolicy } | null>(null)
  if (!rt) return null

  const check = async () => {
    if (checking) return
    setChecking(true)
    try {
      const r = await rt.engine.manualCheck()
      if (r.kind === 'latest') toast.ok(t('update.latest'))
      else if (r.kind === 'failed') toast.error(t('update.checkFailed'))
      else if (r.decision.level !== 'force') setFound({ decision: r.decision, policy: r.policy })   // force: the force screen is already up
    } catch {
      toast.error(t('update.checkFailed'))
    } finally {
      setChecking(false)
    }
  }
  const close = () => setFound(null)

  return (
    <>
      <ListRow
        title={checking ? t('update.checking') : t('update.checkNow')}
        icon="refresh"
        iconTone="neutral"
        disabled={checking}
        onPress={() => { void check() }}
      />
      <SquareCorners>
        <AppSheet visible={!!found} onClose={close} title={t('update.title')} hideTitle detents={['fit']} scrollable>
          {found ? (
            <UpdateCard
              policy={found.policy}
              decision={found.decision}
              variant={found.decision.level === 'nudge' ? 'nudge' : 'soft'}
              canOpenStore={ui.canOpenStore || rt.canOpenStore()}
              onLater={close}
              onSkip={() => { rt.engine.skip(found.decision); close() }}
            />
          ) : null}
        </AppSheet>
      </SquareCorners>
    </>
  )
}
