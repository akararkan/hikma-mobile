/* =========================================================
   Step 3 of 11: what's your name?

   Two boxes: first name (required) and last name (optional, many people
   use one name). The full name others will see is built from them and
   shown live. The rules are signup-core's validateNames (letters, marks,
   apostrophe, hyphen, ZWNJ inside words; one alphabet per word; 40 at
   most); each refusal is one short line under the box it belongs to.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { normalizeName, validateNames } from '@nibras/signup-core'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Button, Field, Text, fireHaptic } from '@/shared/ui'
import { InlineMessage } from '../components/InlineMessage'
import { StepLayout } from '../components/StepLayout'
import { describeFailure, isStepOrder, nameFieldOf, nameMsg, type Msg } from '../lib/errors'
import { ROUTES } from '../lib/flow'
import { useSignupText } from '../lib/useSignupText'
import { useStepGuard } from '../hooks/useStepGuard'
import { useBackLock } from '../state/chrome'
import { useSignup } from '../state/SignupContext'

type FieldErrors = { first?: Msg; last?: Msg; form?: Msg }

export default function NameScreen() {
  const t = useTheme()
  const router = useRouter()
  const { t: tr, msg } = useSignupText()
  const s = useSignup()
  const blocked = useStepGuard('name')

  const [first, setFirst] = React.useState(s.names?.first ?? '')
  const [last, setLast] = React.useState(s.names?.last ?? '')
  const [errors, setErrors] = React.useState<FieldErrors>({})
  const [busy, setBusy] = React.useState(false)
  const lastRef = React.useRef<any>(null)
  useBackLock(busy)

  const checked = React.useMemo(() => validateNames(first, last), [first, last])
  /* What others will see: the cleaned full name once it is valid, otherwise what is typed so far (cleaned the same way). */
  const full = checked.ok ? checked.value.full : [normalizeName(first), normalizeName(last)].filter(Boolean).join(' ')

  if (blocked) return blocked

  const submit = async () => {
    if (busy) return
    if (!checked.ok) {
      const field: 'first' | 'last' = checked.code.startsWith('last:') ? 'last' : 'first'
      setErrors({ [field]: nameMsg(checked.code) })
      fireHaptic('error')
      return
    }
    setBusy(true)
    setErrors({})
    const r = await s.saveName(checked.value.first, checked.value.last)
    setBusy(false)
    if (r.ok) { router.replace(ROUTES.birthday as Href); return }
    fireHaptic('error')
    if (isStepOrder(r.failure)) { void s.resync(); return }
    const m = describeFailure(r.failure)
    const field = nameFieldOf(r.failure)
    setErrors(field ? { [field]: m } : { form: m })
  }

  return (
    <StepLayout
      title={tr('signup.name.title')}
      subtitle={tr('signup.name.subtitle')}
      footer={
        <Button
          label={busy ? tr('signup.checking') : tr('signup.continue')}
          onPress={submit}
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={first.trim().length === 0}
        />
      }
    >
      <Field
        label={tr('signup.name.first')}
        value={first}
        onChangeText={v => { setFirst(v); setErrors(e => ({ ...e, first: undefined, form: undefined })) }}
        error={errors.first ? msg(errors.first) : null}
        icon="person"
        placeholder={tr('signup.name.firstPlaceholder')}
        autoCapitalize="words"
        autoComplete="given-name"
        textContentType="givenName"
        returnKeyType="next"
        onSubmitEditing={() => lastRef.current?.focus()}
        editable={!busy}
        autoFocus
        required
      />
      <Field
        ref={lastRef}
        label={tr('signup.name.last')}
        value={last}
        onChangeText={v => { setLast(v); setErrors(e => ({ ...e, last: undefined, form: undefined })) }}
        error={errors.last ? msg(errors.last) : null}
        icon="person"
        placeholder={tr('signup.name.lastPlaceholder')}
        autoCapitalize="words"
        autoComplete="family-name"
        textContentType="familyName"
        returnKeyType="go"
        onSubmitEditing={submit}
        editable={!busy}
      />

      {/* One element: "Others will see: Aso Karim". */}
      <View
        accessible
        accessibilityLabel={`${tr('signup.name.previewLabel')}: ${full || tr('signup.name.previewEmpty')}`}
        style={[styles.preview, { backgroundColor: t.colors.surfaceSunken, borderRadius: t.radius.md }]}
      >
        <Avatar name={full || '· ·'} seed={full || 'new'} size={40} />
        <View style={styles.flex}>
          <Text variant="footnote" tone="muted" align="ui">{tr('signup.name.previewLabel')}</Text>
          <Text variant="bodyStrong" numberOfLines={1} align="auto">{full || tr('signup.name.previewEmpty')}</Text>
        </View>
      </View>

      {errors.form ? <InlineMessage text={msg(errors.form)} /> : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: 56 },
})
