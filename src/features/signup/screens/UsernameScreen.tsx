/* =========================================================
   Step 5 of 11: choose a username.

   - typed in any case, saved lowercase; a leading "@" is fine;
   - checked live (400 ms after the last key) in ONE call that also fetches
     up to six free suggestions made from the person's name;
   - taken, reserved and held all read the same ("That username isn't
     available."), so nothing about who owns what leaks;
   - choosing one holds it for 10 minutes for this sign-up.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { space } from '@/shared/theme/tokens'
import { Button, Chip, Field, Text, fireHaptic } from '@/shared/ui'
import { InlineMessage } from '../components/InlineMessage'
import { Notice } from '../components/Notice'
import { StepLayout } from '../components/StepLayout'
import { describeFailure, isStepOrder, limitMsg, type Msg } from '../lib/errors'
import { ROUTES } from '../lib/flow'
import { isolateLtr } from '../lib/phone'
import { candidatesFor, localName, seedOf, statusOf, type NameStatus } from '../lib/username'
import { useSignupText } from '../lib/useSignupText'
import { useStepGuard } from '../hooks/useStepGuard'
import { useBackLock } from '../state/chrome'
import { useSignup } from '../state/SignupContext'

type Live = { kind: 'idle' } | { kind: 'checking' } | { kind: NameStatus } | { kind: 'limited' } | { kind: 'offline' }

export default function UsernameScreen() {
  const router = useRouter()
  const { t: tr, msg } = useSignupText()
  const s = useSignup()
  const { checkUsernames, saveUsername, names, sessionId } = s
  const blocked = useStepGuard('username')

  const [value, setValue] = React.useState(s.username ?? '')
  const [live, setLive] = React.useState<Live>({ kind: 'idle' })
  const [suggestions, setSuggestions] = React.useState<readonly string[]>([])
  const [error, setError] = React.useState<Msg | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [minorNote, setMinorNote] = React.useState(true)
  const first = React.useRef(true)
  useBackLock(busy)

  const local = React.useMemo(() => localName(value), [value])
  const typed = local.kind === 'valid' ? local.value : null
  const seed = React.useMemo(() => seedOf(sessionId() ?? 'x'), [sessionId])

  /* The live check: the typed name (when valid) and six suggestions in one call. The first run (nothing typed yet) has no delay. */
  React.useEffect(() => {
    if (!sessionId()) return
    let cancelled = false
    const wait = first.current ? 0 : 400
    first.current = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows "checking" the moment a valid name is typed
    setLive(typed ? { kind: 'checking' } : { kind: 'idle' })
    const timer = setTimeout(async () => {
      const r = await checkUsernames(candidatesFor(names?.first ?? '', names?.last ?? null, typed, seed))
      if (cancelled) return
      if (!r.ok) {
        const f = r.failure
        setLive(typed ? (f.kind === 'offline' ? { kind: 'offline' } : f.kind === 'api' && f.status === 429 ? { kind: 'limited' } : { kind: 'idle' }) : { kind: 'idle' })
        return
      }
      setSuggestions(r.value.suggestions)
      setLive(typed ? { kind: statusOf(typed, r.value) } : { kind: 'idle' })
    }, wait)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [typed, checkUsernames, names, seed, sessionId])

  if (blocked) return blocked

  const submit = async () => {
    if (busy) return
    if (local.kind === 'empty') return
    if (local.kind === 'invalid') { setError(local.msg); fireHaptic('error'); return }
    setBusy(true)
    setError(null)
    const r = await saveUsername(local.value)
    setBusy(false)
    if (r.ok) { s.dismissUsernameNotice(); router.replace(ROUTES.secure as Href); return }
    fireHaptic('error')
    if (isStepOrder(r.failure)) { void s.resync(); return }
    if (r.failure.kind === 'api' && r.failure.code === 'SIGNUP_USERNAME_UNAVAILABLE') setLive({ kind: 'unavailable' })
    setError(describeFailure(r.failure))
  }

  const shownError: Msg | null = error ?? (local.kind === 'invalid' && local.code !== 'too_short' ? local.msg : null)
  const canGo = local.kind === 'valid' && live.kind !== 'unavailable'
  const chips = suggestions.filter(x => x !== typed)

  return (
    <StepLayout
      title={tr('signup.username.title')}
      subtitle={tr('signup.username.subtitle')}
      footer={
        <Button
          label={busy ? tr('signup.checking') : tr('signup.continue')}
          onPress={submit}
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={!canGo}
        />
      }
    >
      {s.usernameNotice ? <Notice tone="warning" onDismiss={s.dismissUsernameNotice}>{msg(s.usernameNotice)}</Notice> : null}
      {s.ageGroup === 'minor' && minorNote ? <Notice tone="info" onDismiss={() => setMinorNote(false)}>{tr('signup.birthday.minorNote')}</Notice> : null}

      <Field
        label={tr('signup.username.field')}
        value={value}
        onChangeText={v => { setValue(v); setError(null) }}
        error={shownError ? msg(shownError) : null}
        hint={tr('signup.username.hint')}
        icon="at"
        placeholder={tr('signup.username.placeholder')}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        textContentType="username"
        keyboardType="ascii-capable"
        returnKeyType="go"
        onSubmitEditing={submit}
        editable={!busy}
        autoFocus
      />

      {live.kind === 'checking' ? <InlineMessage tone="muted" icon="info" text={tr('signup.username.checking')} /> : null}
      {live.kind === 'available' && typed ? (
        <>
          <InlineMessage tone="success" text={tr('signup.username.available', { name: isolateLtr(typed) })} />
          <InlineMessage tone="muted" icon="clock" text={tr('signup.username.hold')} />
        </>
      ) : null}
      {live.kind === 'unavailable' && !error ? <InlineMessage text={tr('signup.username.unavailable')} /> : null}
      {live.kind === 'limited' ? <InlineMessage tone="muted" text={msg(limitMsg('too_soon'))} /> : null}
      {live.kind === 'offline' ? <InlineMessage tone="muted" text={tr('signup.err.offline')} /> : null}

      {chips.length > 0 ? (
        <View>
          <Text variant="subhead" tone="secondary" weight="600" align="ui" style={styles.chipsLabel}>{tr('signup.username.suggestions')}</Text>
          <View style={styles.chips}>
            {chips.map(name => (
              <Chip
                key={name}
                label={isolateLtr(name)}
                onPress={() => { fireHaptic('select'); setValue(name); setError(null) }}
                accessibilityLabel={tr('signup.username.suggestionA11y', { name })}
                selected={name === typed}
                tone="accent"
              />
            ))}
          </View>
        </View>
      ) : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  chipsLabel: { marginBottom: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
})
