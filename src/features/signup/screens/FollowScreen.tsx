/* =========================================================
   Step 10 of 11: follow accounts to start.

   GET /me/starter-follows: contact matches first (at most 12), then
   accounts for the chosen topics, then popular ones; 30 at most.
   Follow uses the app's one follow write (optimistic, rolled back
   with a message); a private account shows "Requested". There is no
   "Follow all", and "Follow 5" is a hint, not a gate.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '@/shared/theme/tokens'
import { Button, Spinner, Text } from '@/shared/ui'
import { suggestedFrom, type SuggestedAccount } from '@/features/suggestions/lib/suggestion'
import { InlineMessage } from '../components/InlineMessage'
import { PersonRow } from '../components/PersonRow'
import { StepLayout } from '../components/StepLayout'
import { meApi } from '../api/meClient'
import { useFollowToggle } from '../hooks/useFollowToggle'
import { useOnboardingAdvance } from '../hooks/useOnboardingAdvance'
import { describeOnboardingFailure } from '../lib/onboardingErrors'
import type { OnbKey } from '../lib/onboardingStrings'
import { useOnboardingText } from '../lib/useOnboardingText'

export default function FollowScreen() {
  const { t: tr, tn } = useOnboardingText()
  const adv = useOnboardingAdvance('follow')
  const [people, setPeople] = React.useState<SuggestedAccount[] | null>(null)
  const [failed, setFailed] = React.useState<OnbKey | null>(null)
  const follows = useFollowToggle()

  const load = React.useCallback(async () => {
    setFailed(null)
    const r = await meApi.starterFollows()
    if (!r.ok) { setFailed(describeOnboardingFailure(r.failure)); return }
    const seen = new Set<string>()
    setPeople(r.value.flatMap(e => { const a = suggestedFrom(e.card); if (!a || seen.has(a.id)) return []; seen.add(a.id); return [a] }))
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its awaited network answer
  React.useEffect(() => { void load() }, [load])

  const n = follows.countFollowed

  return (
    <StepLayout
      title={tr('onb.follow.title')}
      subtitle={tr('onb.follow.subtitle')}
      footer={
        <View style={styles.actions}>
          <Button label={n > 0 ? tn('onb.follow.continueWith', n) : tr('onb.continue')} onPress={adv.next} variant="primary" size="lg" block />
          {n === 0 ? <Button label={tr('onb.skip')} onPress={adv.next} variant="ghost" size="md" block /> : null}
        </View>
      }
    >
      {people === null && !failed ? <View style={styles.center}><Spinner label={tr('onb.loading')} /></View> : null}
      {failed ? (
        <>
          <InlineMessage text={`${tr('onb.follow.loadErr')} ${tr(failed)}`} />
          <Button label={tr('onb.retry')} onPress={() => void load()} variant="tinted" size="md" block />
        </>
      ) : null}
      {people && people.length === 0 ? <Text variant="callout" tone="muted" align="ui">{tr('onb.follow.empty')}</Text> : null}
      {people ? people.map(a => (
        <PersonRow key={a.id} account={a} follow={follows.status[a.id] ?? a.followStatus} onFollow={() => follows.toggle(a, follows.status[a.id] ?? a.followStatus)} />
      )) : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  actions: { gap: space.xs },
  center: { alignItems: 'center', paddingVertical: space.xxl },
})
