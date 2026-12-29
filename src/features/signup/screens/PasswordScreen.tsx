/* =========================================================
   Step 6 of 11: create a password. The account is made HERE.

   - show/hide, paste allowed, password managers get "new-password";
   - the hints come from signup-core's validatePassword (length, repeated
     characters, your name / username / phone digits). No symbol or digit is
     demanded; the server also refuses very common passwords;
   - the button is the acceptance of the Terms and Privacy Policy (one line);
   - on success the tokens are stored exactly as the old register did
     (AuthContext.completeSignup) and goAfterSecure() moves on.

   If the held username expired or was taken meanwhile (the server answers 409
   and keeps the session), the app tries to re-reserve the same name once; if
   it is gone, step 5 opens again with new suggestions. Nothing typed on the
   other steps is lost.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { api } from '@/shared/api'
import { Button, Field, Icon, Text, Touchable, fireHaptic } from '@/shared/ui'
import { Notice } from '../components/Notice'
import { StepLayout } from '../components/StepLayout'
import { describeFailure, isStepOrder, type Msg } from '../lib/errors'
import { goAfterSecure } from '../lib/afterSecure'
import { ROUTES } from '../lib/flow'
import { isolateLtr } from '../lib/phone'
import { passwordHints } from '../lib/password'
import { useSignupText } from '../lib/useSignupText'
import { useStepGuard } from '../hooks/useStepGuard'
import { useBackLock } from '../state/chrome'
import { useSignup, type Act } from '../state/SignupContext'

export default function PasswordScreen() {
  const t = useTheme()
  const router = useRouter()
  const { t: tr, msg } = useSignupText()
  const s = useSignup()
  const blocked = useStepGuard('secure')

  const [password, setPassword] = React.useState('')
  const [reveal, setReveal] = React.useState(false)
  const [error, setError] = React.useState<Msg | null>(null)
  const [phoneTaken, setPhoneTaken] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const working = React.useRef(false)
  useBackLock(busy)

  const hints = React.useMemo(() => passwordHints(password, {
    username: s.username,
    names: [s.names?.first ?? '', s.names?.last ?? ''],
    phoneDigits: s.phone?.e164 ?? null,
  }), [password, s.username, s.names, s.phone])

  if (blocked) return blocked

  const submit = async () => {
    if (working.current || !hints.valid) return
    working.current = true
    setBusy(true)
    setError(null)
    setPhoneTaken(false)

    let r: Act<{ nextStep: string }> = await s.complete(password)
    /* E9: the held name is gone. Take it again if it is still free, once. */
    if (!r.ok && r.failure.kind === 'api' && r.failure.code === 'SIGNUP_USERNAME_UNAVAILABLE' && s.username) {
      const again = await s.saveUsername(s.username)
      if (again.ok) r = await s.complete(password)
    }

    working.current = false
    setBusy(false)
    if (r.ok) {
      fireHaptic('success')
      /* Consent evidence for the sentence above the button. Fire-and-forget: a failure must not undo an account that exists. */
      void api.settings.app.acceptPolicy('terms').catch(() => {})
      void api.settings.app.acceptPolicy('privacy').catch(() => {})
      goAfterSecure({ replace: href => router.replace(href as Href) }, r.value.nextStep)
      return
    }

    fireHaptic('error')
    const f = r.failure
    if (isStepOrder(f)) { void s.resync(); return }
    if (f.kind === 'api' && f.code === 'SIGNUP_USERNAME_UNAVAILABLE') { s.reopenUsername(); router.replace(ROUTES.username as Href); return }
    if (f.kind === 'api' && f.code === 'SIGNUP_PHONE_TAKEN') setPhoneTaken(true)
    setError(describeFailure(f))
  }

  const bar = hints.strength === 'strong' ? 3 : hints.strength === 'okay' ? 2 : hints.strength === 'short' ? 1 : 0
  const barColor = hints.strength === 'strong' ? t.colors.success : hints.strength === 'okay' ? t.colors.warning : t.colors.danger
  const liveError = hints.msg && hints.msg.key !== 'signup.password.err.too_short' ? hints.msg : null

  return (
    <StepLayout
      title={tr('signup.password.title')}
      subtitle={tr('signup.password.subtitle')}
      footer={
        <View style={styles.actions}>
          <Text variant="footnote" tone="muted" align="center">{tr('signup.password.terms')}</Text>
          <Button
            label={busy ? tr('signup.password.creating') : tr('signup.password.create')}
            onPress={submit}
            variant="primary"
            size="lg"
            block
            loading={busy}
            disabled={!hints.valid}
          />
        </View>
      }
    >
      {s.username ? (
        <View style={[styles.who, { backgroundColor: t.colors.surfaceSunken, borderRadius: t.radius.md }]}>
          <View style={styles.flex}>
            <Text variant="footnote" tone="muted" align="ui">{tr('signup.password.usernameLabel')}</Text>
            <Text variant="bodyStrong" align="ui" numberOfLines={1}>{isolateLtr(`@${s.username}`)}</Text>
          </View>
          <Touchable onPress={() => router.replace(ROUTES.username as Href)} feedback="dim" disabled={busy} accessibilityRole="button" style={styles.change}>
            <Text variant="subhead" tone="accent" weight="600">{tr('signup.password.change')}</Text>
          </Touchable>
        </View>
      ) : null}

      <Field
        label={tr('signup.password.field')}
        value={password}
        onChangeText={v => { setPassword(v); setError(null); setPhoneTaken(false) }}
        error={error && !phoneTaken ? msg(error) : liveError ? msg(liveError) : null}
        icon="lock"
        secureTextEntry={!reveal}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={submit}
        editable={!busy}
        autoFocus
        action={{ icon: reveal ? 'eyeOff' : 'eye', onPress: () => setReveal(r => !r), label: reveal ? tr('signup.password.hide') : tr('signup.password.show') }}
      />

      <View>
        <View style={styles.bar} accessible={false}>
          {[1, 2, 3].map(i => (
            <View key={i} style={[styles.seg, { backgroundColor: i <= bar ? barColor : t.colors.border, borderRadius: t.radius.xs }]} />
          ))}
        </View>
        <Text variant="footnote" tone="muted" align="ui" style={styles.strength} accessibilityLiveRegion="polite">
          {tr(`signup.password.strength.${hints.strength}` as const)}
        </Text>
      </View>

      <View style={styles.rules}>
        <Rule ok={hints.lengthOk} text={tr('signup.password.rule.length')} />
        <Rule ok={hints.identityOk && password.length > 0} text={tr('signup.password.rule.identity')} />
      </View>

      {phoneTaken && error ? (
        <Notice tone="warning" actionLabel={tr('signup.signIn')} onAction={() => router.replace('/(auth)/sign-in' as Href)}>{msg(error)}</Notice>
      ) : null}
    </StepLayout>
  )
}

function Rule({ ok, text }: { ok: boolean; text: string }) {
  const t = useTheme()
  const { t: tr } = useSignupText()
  return (
    <View style={styles.rule} accessible accessibilityLabel={`${text}: ${ok ? tr('signup.password.rule.met') : tr('signup.password.rule.open')}`}>
      <View style={[styles.dot, { backgroundColor: ok ? t.colors.success : 'transparent', borderColor: ok ? t.colors.success : t.colors.borderStrong }]}>
        {ok ? <Icon name="check" size={10} color={t.colors.textOnAccent} /> : null}
      </View>
      <Text variant="footnote" tone={ok ? 'secondary' : 'muted'} align="ui" style={styles.flex}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { gap: space.sm },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingStart: space.md, paddingEnd: space.xs, minHeight: 56 },
  change: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  bar: { flexDirection: 'row', gap: space.xs },
  seg: { flex: 1, height: 4 },
  strength: { marginTop: space.xs2 },
  rules: { gap: space.sm },
  rule: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, minHeight: 24 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
})
