/* =========================================================
   Step 2 of 11: enter the code.

   Six boxes behind one input, so SMS auto-fill and paste work (a code
   pasted with spaces or Arabic-Indic digits is accepted). The sixth digit
   submits. A new code can be asked for when the timer the server set
   (`resendAfterMs`) runs out. "Wrong number?" goes back to step 1 with what
   was typed still in the box.

   Limits are answered in plain words and never as a code; a number that
   already has an account is sent to sign-in after the code (never before:
   nothing here says whether a number is known until it is proven).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { space } from '@/shared/theme/tokens'
import { Button, Spinner, Text, Touchable, fireHaptic, toast } from '@/shared/ui'
import { OtpInput } from '@/features/auth/components/OtpInput'
import { takeDevCode } from '../api/httpTransport'
import { InlineMessage } from '../components/InlineMessage'
import { Notice } from '../components/Notice'
import { StepLayout } from '../components/StepLayout'
import { describeFailure, type Msg } from '../lib/errors'
import { ROUTES } from '../lib/flow'
import { isolateLtr, prettyNumber } from '../lib/phone'
import { clock } from '../lib/time'
import { useSignupText } from '../lib/useSignupText'
import { useCountdown } from '../hooks/useCountdown'
import { useStepGuard } from '../hooks/useStepGuard'
import { useBackLock } from '../state/chrome'
import { useSignup } from '../state/SignupContext'

export default function CodeScreen() {
  const router = useRouter()
  const { t: tr, msg } = useSignupText()
  const s = useSignup()
  const blocked = useStepGuard('otp')

  const [code, setCode] = React.useState('')
  const [error, setError] = React.useState<Msg | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [shake, setShake] = React.useState(0)
  const [exists, setExists] = React.useState(false)
  const [resends, setResends] = React.useState(0)
  /* DEV ONLY: the test server echoes the code in a header (never in a release build, never logged). */
  const [devCode, setDevCode] = React.useState<string | null>(() => takeDevCode())
  const working = React.useRef(false)
  useBackLock(busy)

  const left = useCountdown(s.resendAt)

  const verify = async (value: string) => {
    if (working.current || value.length !== 6) return
    working.current = true
    setBusy(true)
    setError(null)
    const r = await s.verify(value)
    working.current = false
    setBusy(false)
    if (!r.ok) {
      fireHaptic('error')
      setCode('')
      setShake(n => n + 1)
      setError(describeFailure(r.failure))
      return
    }
    if (r.value === 'exists') { setExists(true); return }
    fireHaptic('success')
    router.replace(ROUTES.name as Href)
  }

  const resend = async () => {
    if (sending || left > 0) return
    setSending(true)
    setError(null)
    const r = await s.resend()
    setSending(false)
    if (r.ok) { setResends(n => n + 1); setCode(''); setDevCode(takeDevCode()); toast.ok(tr('signup.code.resent')); return }
    fireHaptic('error')
    setError(describeFailure(r.failure))
  }

  const wrongNumber = () => { void s.changeNumber({ keepDraft: true }); router.replace(ROUTES.phone as Href) }

  if (blocked) return blocked

  if (exists) {
    return (
      <StepLayout
        title={tr('signup.code.exists.title')}
        subtitle={tr('signup.code.exists.body')}
        footer={<Button label={tr('signup.signIn')} onPress={() => router.replace('/(auth)/sign-in' as Href)} variant="primary" size="lg" block />}
      />
    )
  }

  const number = s.phone ? isolateLtr(prettyNumber(s.phone.e164)) : ''

  return (
    <StepLayout
      title={tr('signup.code.title')}
      subtitle={tr('signup.code.subtitle', { number })}
      footer={
        <Button
          label={busy ? tr('signup.code.checking') : tr('signup.continue')}
          onPress={() => { void verify(code) }}
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={code.length !== 6}
        />
      }
    >
      <OtpInput value={code} onChangeText={v => { setCode(v); setError(null) }} onComplete={v => { void verify(v) }} shakeKey={shake} />

      {busy ? (
        <View style={styles.row} accessibilityLiveRegion="polite">
          <Spinner size="small" />
          <Text variant="footnote" tone="muted">{tr('signup.code.checking')}</Text>
        </View>
      ) : null}
      {error ? <InlineMessage text={msg(error)} /> : null}

      {devCode ? (
        <Notice tone="info" actionLabel={tr('signup.dev.fill')} onAction={() => { setCode(devCode); void verify(devCode) }}>
          {tr('signup.dev.code', { code: devCode })}
        </Notice>
      ) : null}

      <View style={styles.resend}>
        {left > 0 ? (
          <Text variant="callout" tone="muted" align="center">{tr('signup.code.resendIn', { time: clock(left) })}</Text>
        ) : (
          <Button
            label={sending ? tr('signup.code.resending') : tr('signup.code.resend')}
            onPress={resend}
            variant="secondary"
            size="md"
            loading={sending}
            disabled={busy}
          />
        )}
      </View>

      {resends >= 2 ? <Notice tone="info">{tr('signup.code.noCode')}</Notice> : null}

      <Touchable onPress={wrongNumber} feedback="dim" disabled={busy} accessibilityRole="button" style={styles.wrong}>
        <Text variant="subhead" tone="accent" weight="600" align="center">{tr('signup.code.wrongNumber')} {tr('signup.code.change')}</Text>
      </Touchable>
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  resend: { alignItems: 'center', minHeight: 44, justifyContent: 'center', marginTop: space.sm },
  wrong: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm },
})
