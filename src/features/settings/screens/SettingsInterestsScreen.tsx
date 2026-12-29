/* =========================================================
   Settings > What I want to see.

   The same chip grid as step 7 of sign-up (one component, so the two
   can never differ). Saving replaces the old choice (PUT
   /me/interests); "Clear my choices" sends both lists empty, which
   clears it and sends the feed back to popular posts. Interests are
   personal data: only the person sees them.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { InterestsEditor } from '@/features/signup/components/InterestsEditor'
import { InlineMessage } from '@/features/signup/components/InlineMessage'
import { meApi } from '@/features/signup/api/meClient'
import { NO_PICKS, samePicks, sanitizePicks, saveKind, visibleTopics, type Picks } from '@/features/signup/lib/interestsLogic'
import { describeOnboardingFailure } from '@/features/signup/lib/onboardingErrors'
import type { OnbKey } from '@/features/signup/lib/onboardingStrings'
import { useOnboardingText } from '@/features/signup/lib/useOnboardingText'
import type { Topic } from '@/features/signup/api/meApi'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, ConfirmSheet, Header, Screen, ScreenScroll, Spinner, Text, toast, useSheetState } from '@/shared/ui'

export default function SettingsInterestsScreen() {
  const t = useTheme()
  const { t: tr } = useOnboardingText()
  const [topics, setTopics] = React.useState<Topic[] | null>(null)
  const [saved, setSaved] = React.useState<Picks>(NO_PICKS)
  const [picks, setPicks] = React.useState<Picks>(NO_PICKS)
  const [failed, setFailed] = React.useState<OnbKey | null>(null)
  const [error, setError] = React.useState<OnbKey | null>(null)
  const [busy, setBusy] = React.useState(false)
  const clear = useSheetState()

  const load = React.useCallback(async () => {
    setFailed(null)
    const [list, mine] = await Promise.all([meApi.topics(), meApi.getInterests()])
    if (!list.ok) { setFailed(describeOnboardingFailure(list.failure)); return }
    if (!mine.ok) { setFailed(describeOnboardingFailure(mine.failure)); return }
    const shown = visibleTopics(list.value)
    const have = sanitizePicks(mine.value, new Set(shown.map(x => x.id)))
    setTopics(shown); setSaved(have); setPicks(have)
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its awaited network answers
  React.useEffect(() => { void load() }, [load])

  const catalog = React.useMemo(() => new Set((topics ?? []).map(x => x.id)), [topics])
  const kind = saveKind(picks, catalog)
  const dirty = !samePicks(picks, saved)

  const write = async (next: Picks, message: OnbKey) => {
    setBusy(true); setError(null)
    const r = await meApi.saveInterests({ more: next.more, less: next.less })
    setBusy(false)
    if (!r.ok) { setError(describeOnboardingFailure(r.failure)); return false }
    setSaved(next); setPicks(next)
    toast.ok(tr(message))
    return true
  }

  return (
    <Screen background="sunken">
      <Header back title={tr('onb.settings.interests.title')} />
      <ScreenScroll>
        <View style={{ paddingHorizontal: t.layout.screenPadding, paddingTop: space.md, gap: space.md }}>
          <Text variant="callout" tone="muted" align="ui">{tr('onb.settings.interests.help')}</Text>
          {topics ? (
            <InterestsEditor topics={topics} picks={picks} onChange={setPicks} disabled={busy} />
          ) : failed ? (
            <>
              <InlineMessage text={`${tr('onb.interests.loadErr')} ${tr(failed)}`} />
              <Button label={tr('onb.retry')} onPress={() => void load()} variant="tinted" size="md" block />
            </>
          ) : (
            <View style={{ alignItems: 'center', paddingVertical: space.xxl }}><Spinner label={tr('onb.loading')} /></View>
          )}
          {error ? <InlineMessage text={tr(error)} /> : null}
          {topics ? (
            <View style={{ gap: space.xs, paddingTop: space.sm }}>
              <Button
                label={busy ? tr('onb.saving') : tr('onb.settings.interests.save')}
                onPress={() => void write(picks, kind === 'clear' ? 'onb.settings.interests.cleared' : 'onb.settings.interests.saved')}
                variant="primary"
                size="lg"
                block
                loading={busy}
                disabled={!dirty || kind === 'blocked'}
              />
              <Button label={tr('onb.settings.interests.clear')} onPress={clear.open} variant="ghost" size="md" block disabled={busy || (saved.more.length === 0 && saved.less.length === 0)} />
            </View>
          ) : null}
        </View>
      </ScreenScroll>
      <ConfirmSheet
        visible={clear.visible}
        onClose={clear.close}
        title={tr('onb.settings.interests.clearTitle')}
        message={tr('onb.settings.interests.clearMessage')}
        confirmLabel={tr('onb.settings.interests.clearConfirm')}
        destructive
        loading={busy}
        onConfirm={async () => { if (await write(NO_PICKS, 'onb.settings.interests.cleared')) clear.close() }}
      />
    </Screen>
  )
}
