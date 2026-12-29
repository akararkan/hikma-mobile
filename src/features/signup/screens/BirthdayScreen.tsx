/* =========================================================
   Step 4 of 11: when were you born?

   Three numeric boxes (day, month, year), not a native date picker: they
   read the same in every direction, accept Arabic-Indic digits, and never
   open on today's date. Nothing is pre-filled.

   The SERVER decides the age. Under 13 is answered by the server with
   "blocked" (the session is deleted and the number and device wait 24
   hours); this screen then shows the neutral stop screen, never the date,
   and offers no way back to edit it. The date is typed, sent once, and
   dropped: it is not kept in memory, not logged and not shown again.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { space } from '@/shared/theme/tokens'
import { Button, Field, fireHaptic } from '@/shared/ui'
import { InlineMessage } from '../components/InlineMessage'
import { StepLayout } from '../components/StepLayout'
import { birthMsg, checkBirthParts, digitsOnly } from '../lib/birthday'
import { describeFailure, isStepOrder, type Msg } from '../lib/errors'
import { ROUTES } from '../lib/flow'
import { useSignupText } from '../lib/useSignupText'
import { useStepGuard } from '../hooks/useStepGuard'
import { useBackLock } from '../state/chrome'
import { useSignup } from '../state/SignupContext'

export default function BirthdayScreen() {
  const router = useRouter()
  const { t: tr, msg } = useSignupText()
  const s = useSignup()
  const blocked = useStepGuard('birthday')

  const [day, setDay] = React.useState('')
  const [month, setMonth] = React.useState('')
  const [year, setYear] = React.useState('')
  const [error, setError] = React.useState<Msg | null>(null)
  const [busy, setBusy] = React.useState(false)
  const monthRef = React.useRef<any>(null)
  const yearRef = React.useRef<any>(null)
  useBackLock(busy)

  if (blocked) return blocked

  const clear = () => { setDay(''); setMonth(''); setYear('') }
  const group = tr('signup.birthday.group')

  const submit = async () => {
    if (busy) return
    const c = checkBirthParts(day, month, year, Date.now())
    if (!c.ok) { setError(birthMsg(c.code)); fireHaptic('error'); return }
    setBusy(true)
    setError(null)
    const r = await s.saveBirthday(c.iso)
    setBusy(false)
    if (r.ok) {
      clear()                                   // blocked: the guard moves to the stop screen; ok: on to the username
      if (r.value.kind === 'ok') router.replace(ROUTES.username as Href)
      return
    }
    fireHaptic('error')
    if (isStepOrder(r.failure)) { void s.resync(); return }
    setError(describeFailure(r.failure))
  }

  const edit = (v: string, set: (v: string) => void, max: number, next?: React.RefObject<any>) => {
    const d = digitsOnly(v).slice(0, max)
    set(d)
    setError(null)
    if (next && d.length === max) next.current?.focus()
  }

  return (
    <StepLayout
      title={tr('signup.birthday.title')}
      subtitle={tr('signup.birthday.why')}
      footer={
        <Button
          label={busy ? tr('signup.checking') : tr('signup.continue')}
          onPress={submit}
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={!day || !month || year.length !== 4}
        />
      }
    >
      <View style={styles.row} accessibilityRole="none">
        <Field
          label={tr('signup.birthday.day')}
          accessibilityLabel={`${group}: ${tr('signup.birthday.day')}`}
          value={day}
          onChangeText={v => edit(v, setDay, 2, monthRef)}
          placeholder={tr('signup.birthday.dayPlaceholder')}
          keyboardType="number-pad"
          autoComplete="birthdate-day"
          returnKeyType="next"
          editable={!busy}
          containerStyle={styles.part}
          autoFocus
        />
        <Field
          ref={monthRef}
          label={tr('signup.birthday.month')}
          accessibilityLabel={`${group}: ${tr('signup.birthday.month')}`}
          value={month}
          onChangeText={v => edit(v, setMonth, 2, yearRef)}
          placeholder={tr('signup.birthday.monthPlaceholder')}
          keyboardType="number-pad"
          autoComplete="birthdate-month"
          returnKeyType="next"
          editable={!busy}
          containerStyle={styles.part}
        />
        <Field
          ref={yearRef}
          label={tr('signup.birthday.year')}
          accessibilityLabel={`${group}: ${tr('signup.birthday.year')}`}
          value={year}
          onChangeText={v => edit(v, setYear, 4)}
          placeholder={tr('signup.birthday.yearPlaceholder')}
          keyboardType="number-pad"
          autoComplete="birthdate-year"
          returnKeyType="go"
          onSubmitEditing={submit}
          editable={!busy}
          containerStyle={styles.year}
        />
      </View>
      {error ? <InlineMessage text={msg(error)} /> : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm2 },
  part: { flex: 1, minWidth: 0 },
  year: { flex: 1.5, minWidth: 0 },
})
