/* =========================================================
   Step 7 of 11: what do you want to see?

   A grid of 24 topic chips (GET /interests/topics gives the ids; the
   labels are the app's). Pick 3 to 10; a collapsed "less of" list is
   optional. Continue saves with PUT /me/interests. Every way out is
   open: "Skip: show me popular posts" goes on without saving, and
   "Skip the rest of setup" ends setup (done) and opens Home.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '@/shared/theme/tokens'
import { Button, Spinner, Text, fireHaptic } from '@/shared/ui'
import { InlineMessage } from '../components/InlineMessage'
import { InterestsEditor } from '../components/InterestsEditor'
import { StepLayout } from '../components/StepLayout'
import { meApi } from '../api/meClient'
import type { Topic } from '../api/meApi'
import { NO_PICKS, canContinue, sanitizePicks, visibleTopics, type Picks } from '../lib/interestsLogic'
import { describeOnboardingFailure } from '../lib/onboardingErrors'
import type { OnbKey } from '../lib/onboardingStrings'
import { useOnboardingText } from '../lib/useOnboardingText'
import { useOnboardingAdvance } from '../hooks/useOnboardingAdvance'
import { useBackLock } from '../state/chrome'
import { watchStore } from '@/features/guest/lib/deviceStores'
import { topicIdsForTags } from '@/features/guest/lib/watchStore'
import { useGuestText } from '@/features/guest/lib/useGuestText'

export default function InterestsScreen() {
  const { t: tr } = useOnboardingText()
  const adv = useOnboardingAdvance('interests')
  const { t: gx } = useGuestText()
  const [topics, setTopics] = React.useState<Topic[] | null>(null)
  const [failed, setFailed] = React.useState<OnbKey | null>(null)
  const [picks, setPicks] = React.useState<Picks>(NO_PICKS)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<OnbKey | null>(null)
  useBackLock(busy)

  const load = React.useCallback(async () => {
    setFailed(null)
    const [t, mine] = await Promise.all([meApi.topics(), meApi.getInterests()])
    if (!t.ok) { setFailed(describeOnboardingFailure(t.failure)); return }
    const shown = visibleTopics(t.value)
    setTopics(shown)
    /* Coming back to this step (resume, Back): start from what the server already holds. */
    if (mine.ok) setPicks(sanitizePicks(mine.value, new Set(shown.map(x => x.id))))
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its awaited network answers
  React.useEffect(() => { void load() }, [load])

  const catalog = React.useMemo(() => new Set((topics ?? []).map(x => x.id)), [topics])
  const ready = canContinue(picks, catalog)

  /* "Use what I watched": topics from the reels this person watched as a guest, kept on this phone (never sent). */
  const watched = React.useMemo(
    () => (topics ? topicIdsForTags(watchStore.topics(), [...catalog]) : []),
    [topics, catalog],
  )
  const applyWatched = () => setPicks(p => ({ more: watched, less: p.less.filter(x => !watched.includes(x)) }))
  /* The watch events are deleted when this step is left, whichever way (docs/guest/BRIEF.md 4.6 step 5). */
  const leave = (go: () => void) => () => { watchStore.clear(); go() }

  const save = async () => {
    if (busy || !ready) return
    setBusy(true); setError(null)
    const r = await meApi.saveInterests({ more: picks.more, less: picks.less })
    if (r.ok) { leave(adv.next)(); return }
    setBusy(false)
    fireHaptic('error')
    setError(describeOnboardingFailure(r.failure))
  }

  return (
    <StepLayout
      title={tr('onb.interests.title')}
      subtitle={tr('onb.interests.subtitle')}
      footer={
        <View style={styles.actions}>
          <Button label={busy ? tr('onb.saving') : tr('onb.continue')} onPress={save} variant="primary" size="lg" block loading={busy} disabled={!ready} />
          <Button label={tr('onb.interests.skipPopular')} onPress={leave(adv.next)} variant="ghost" size="md" block disabled={busy} />
          <Button label={tr('onb.interests.skipAll')} onPress={leave(adv.skipAll)} variant="ghost" size="sm" block disabled={busy} />
        </View>
      }
    >
      {topics && watched.length > 0 ? (
        <View style={styles.watched}>
          <Button label={gx('interests.useWatched')} onPress={applyWatched} variant="tinted" size="md" block disabled={busy} />
          <Text variant="caption" tone="muted" align="ui">{gx('interests.useWatched.hint')}</Text>
        </View>
      ) : null}
      {topics ? (
        <InterestsEditor topics={topics} picks={picks} onChange={setPicks} disabled={busy} />
      ) : failed ? (
        <>
          <InlineMessage text={`${tr('onb.interests.loadErr')} ${tr(failed)}`} />
          <Button label={tr('onb.retry')} onPress={() => void load()} variant="tinted" size="md" block />
        </>
      ) : (
        <View style={styles.center}><Spinner label={tr('onb.loading')} /></View>
      )}
      {error ? <InlineMessage text={tr(error)} /> : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  actions: { gap: space.xs },
  watched: { gap: space.xs, marginBottom: space.sm },
  center: { alignItems: 'center', paddingVertical: space.xxl },
})
