/* =========================================================
   Step 1 of 11: your phone number.

   - the country defaults from the phone's region (Iraq when unknown) and Iraq
     leads the list;
   - a national number ("0750 123 4567") or an international one works, and the
     cleaned number is shown before anything is sent;
   - the app sends the typed number, the country and a random install id; the
     server answers the same way for known and unknown numbers.

   This screen also decides what a fresh launch does: when a session id was
   kept (the keychain), it is checked first and the person is moved to the step
   they stopped at (lib/resume.ts).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Redirect, useRouter, type Href } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { COUNTRIES, dialOf, flagOf } from '@/shared/lib/dialCodes.js'
import { getLocales } from '@/shared/device/localization'
import { Button, Field, Icon, Spinner, Text, Touchable, fireHaptic, useSheetState } from '@/shared/ui'
import { CountrySheet } from '../components/CountrySheet'
import { Notice } from '../components/Notice'
import { StepLayout } from '../components/StepLayout'
import { describeFailure, type Msg } from '../lib/errors'
import { ROUTES, routeForSnapshot } from '../lib/flow'
import { checkPhone, defaultRegion, isolateLtr, orderCountries, phoneMsg, type Country } from '../lib/phone'
import { useSignupText } from '../lib/useSignupText'
import { useStepGuard } from '../hooks/useStepGuard'
import { useBackLock } from '../state/chrome'
import { useSignup } from '../state/SignupContext'

export default function PhoneScreen() {
  const t = useTheme()
  const router = useRouter()
  const { t: tr, msg } = useSignupText()
  const s = useSignup()
  const blocked = useStepGuard('phone')
  const picker = useSheetState()

  const rows = React.useMemo(() => orderCountries(COUNTRIES as Country[]), [])
  const [region, setRegion] = React.useState(() => s.phoneDraft?.region ?? defaultRegion(getLocales()[0]?.regionCode, rows))
  const [raw, setRaw] = React.useState(() => s.phoneDraft?.raw ?? '')
  const [error, setError] = React.useState<Msg | null>(null)
  const [busy, setBusy] = React.useState(false)
  useBackLock(busy)

  const check = React.useMemo(() => checkPhone(raw, region), [raw, region])
  const country = rows.find(c => c.iso2 === region)

  if (blocked) return blocked
  /* A session was kept and the server still knows it: carry on where the person stopped. */
  if (s.hydration === 'ready' && s.snapshot.hasSession) return <Redirect href={routeForSnapshot(s.snapshot) as Href} />

  if (s.hydration !== 'ready') {
    return (
      <StepLayout title={tr('signup.phone.title')}>
        {s.hydration === 'checking' ? (
          <View style={styles.center} accessibilityLiveRegion="polite">
            <Spinner label={tr('signup.phone.resuming')} />
            <Text variant="callout" tone="muted" align="center">{tr('signup.phone.resuming')}</Text>
          </View>
        ) : (
          <>
            <Notice tone="warning">{tr('signup.phone.resumeOffline')}</Notice>
            <Button label={tr('signup.retry')} onPress={s.retryResume} variant="primary" size="lg" block />
            <Button label={tr('signup.phone.startOver')} onPress={() => { void s.startOver() }} variant="secondary" size="lg" block />
          </>
        )}
      </StepLayout>
    )
  }

  const submit = async () => {
    if (busy) return
    if (!check.ok) { setError(phoneMsg(check.code)); fireHaptic('error'); return }
    setBusy(true)
    setError(null)
    s.setPhoneDraft({ raw, region })
    s.dismissNotice()
    const r = await s.sendCode({ e164: check.e164, region, pretty: check.pretty })
    setBusy(false)
    if (r.ok) { router.replace(ROUTES.otp as Href); return }
    fireHaptic('error')
    setError(describeFailure(r.failure))
  }

  return (
    <StepLayout
      title={tr('signup.phone.title')}
      subtitle={tr('signup.phone.subtitle')}
      footer={
        <Button
          label={busy ? tr('signup.phone.sending') : tr('signup.phone.send')}
          onPress={submit}
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={raw.trim().length === 0}
        />
      }
    >
      {s.notice ? <Notice tone="info" onDismiss={s.dismissNotice}>{msg(s.notice)}</Notice> : null}

      <View>
        <Text variant="subhead" tone="secondary" weight="600" align="ui" style={styles.label}>{tr('signup.phone.country')}</Text>
        <Touchable
          onPress={picker.open}
          feedback="tint"
          noAutoHitSlop
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={tr('signup.phone.countryA11y', { name: country?.name ?? region, dial: dialOf(region) })}
          style={[styles.country, { backgroundColor: t.colors.surface, borderColor: t.colors.border, borderWidth: t.rule.course, borderRadius: t.radius.field }]}
        >
          <Text variant="body">{flagOf(region)}</Text>
          <Text variant="body" align="ui" style={styles.flex} numberOfLines={1}>{country?.name ?? region}</Text>
          <Text variant="callout" tone="muted">{isolateLtr(`+${dialOf(region)}`)}</Text>
          <Icon name="down" size={14} color={t.colors.textMuted} />
        </Touchable>
      </View>

      <Field
        label={tr('signup.phone.field')}
        value={raw}
        onChangeText={v => { setRaw(v); setError(null) }}
        error={error ? msg(error) : null}
        icon="phone"
        placeholder={tr('signup.phone.placeholder')}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={submit}
        editable={!busy}
        autoFocus
      />

      {check.ok ? (
        <Text variant="callout" tone="secondary" align="ui">{tr('signup.phone.cleaned', { number: isolateLtr(check.pretty) })}</Text>
      ) : null}

      <View style={styles.noteRow}>
        <Icon name="info" size={16} color={t.colors.textMuted} style={styles.noteIcon} />
        <Text variant="footnote" tone="muted" align="ui" style={styles.flex}>{tr('signup.phone.note')}</Text>
      </View>

      <Touchable
        onPress={() => router.replace('/(auth)/sign-in' as Href)}
        feedback="dim"
        disabled={busy}
        accessibilityRole="link"
        style={styles.signIn}
      >
        <Text variant="subhead" tone="secondary" align="center">
          {tr('signup.phone.haveAccount')} <Text variant="subhead" tone="accent" weight="600" underline>{tr('signup.signIn')}</Text>
        </Text>
      </Touchable>

      <CountrySheet
        visible={picker.visible}
        onClose={picker.close}
        rows={rows}
        selected={region}
        onSelect={iso => { setRegion(iso); setError(null); picker.close() }}
      />
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { marginBottom: space.xs2 },
  center: { alignItems: 'center', gap: space.md, paddingVertical: space.huge },
  country: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, minHeight: 48, paddingHorizontal: space.md },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  noteIcon: { marginTop: space.xxs },
  signIn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm },
})
