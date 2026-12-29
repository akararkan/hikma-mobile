/* =========================================================
   Sign in.

   Two error contracts matter here and both come from the docs:

   1. Never re-word what the backend sends. `errorText(e)`
      returns the server's own message for a known envelope, so
      the banner shows that verbatim; only the framing around
      it is ours.
   2. A 2FA account returns a CHALLENGE, not a session —
      nothing is stored, `signedIn` stays false, and the
      mfaToken goes to an in-memory store rather than a route
      param (route params are persisted by the navigator).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { Redirect, useRouter, type Href } from 'expo-router'
import * as Clipboard from '@/shared/device/clipboard'
import { useTranslation } from 'react-i18next'
import { codeOf, errorText, traceRef } from '@/shared/api'
import { FormField, applyServerErrors, useZodForm, z } from '@/shared/forms'
import { useAuth, useAuthGate } from '@/shared/session/AuthContext'
import { resolvePostAuthRoute } from '@/features/guest/lib/postAuth'
import { setMfaChallenge, takeSignInNotice } from '@/features/auth/services/mfaChallenge'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  Button, Callout, Divider, Text, Touchable, fireHaptic, toast,
} from '@/shared/ui'
import { BrandBand } from '@/shared/ui/brand/BrandBand'

/* Validation messages are built from `t` so they follow the language. The
   identifier is trimmed by the schema; the password is sent exactly as typed. */
const makeSchema = (t: (k: string) => string) => z.object({
  identifier: z.string().trim().min(1, t('auth.errors.identifierRequired')),
  password: z.string().min(1, t('auth.errors.passwordRequired')),
})

export default function SignInScreen() {
  const t = useTheme()
  const router = useRouter()
  const gate = useAuthGate()
  /* A guest who came here from the gate goes back to the screen they were on (docs/guest 4.6); everyone else, Home.
     Read in the render where the session appears, before the replay hook clears the stored intent. */
  const afterSignIn = React.useMemo(() => resolvePostAuthRoute(), [gate === 'allow'])   // eslint-disable-line react-hooks/exhaustive-deps
  const { login, consumeSignedOutReason } = useAuth()

  const { t: tr } = useTranslation()
  const schema = React.useMemo(() => makeSchema(tr), [tr])
  const form = useZodForm(schema, { identifier: '', password: '' })
  const { control, handleSubmit, setValue, watch } = form
  const [reveal, setReveal] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [formError, setFormError] = React.useState<any>(null)
  const [notice, setNotice] = React.useState<string | null>(null)

  const passwordRef = React.useRef<any>(null)

  /* Read-and-clear, once: the "why am I here" line must not survive into the
     next attempt. Two sources — http.js parks a signed-out reason, and the
     2FA screen parks a dead-challenge explanation on its way back. */
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derives local state from [consumeSignedOutReason]; the update must follow that change, so it runs in the effect
    setNotice(consumeSignedOutReason() || takeSignInNotice())
  }, [consumeSignedOutReason])

  const filled = watch(['identifier', 'password']).every(v => (v ?? '').length > 0)
  const canSubmit = filled && !busy

  const submit = handleSubmit(async ({ identifier, password }) => {
    setBusy(true)
    setFormError(null)
    try {
      const res: any = await login({ identifier, password })
      if (res?.mfaRequired) {
        setMfaChallenge({ mfaToken: res.mfaToken, expiresIn: res.expiresIn })
        setBusy(false)
        setValue('password', '')
        router.push('/(auth)/two-factor')
        return
      }
      /* Success needs no navigation — `signedIn` flipping true makes the
         layout's gate redirect. */
      fireHaptic('success')
    } catch (e: any) {
      setBusy(false)
      fireHaptic('error')
      const code = codeOf(e)
      if (code === 'VALIDATION_FAILED' && applyServerErrors(form, e, { username: 'identifier' })) {
        /* Field-level — rendered by the fields themselves. */
      } else {
        setFormError(e)
        /* Clear the password only — retyping an email you already got right
           is a punishment for the server's mistake. */
        setValue('password', '')
      }
    }
  })

  if (gate === 'allow') return <Redirect href={afterSignIn as Href} />

  const code = codeOf(formError)
  const needsHelp = ['AUTH_ACCOUNT_DISABLED', 'AUTH_ACCOUNT_LOCKED', 'AUTH_ACCOUNT_EXPIRED', 'AUTH_CREDENTIALS_EXPIRED'].includes(code)

  return (
    <KeyboardAwareScrollView
      style={{ flex: 1, backgroundColor: t.colors.bg }}
      contentContainerStyle={styles.content}
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <BrandBand caption={tr('auth.welcomeBack')} />

      <View style={styles.column}>

        {notice ? (
          <Callout tone="warning" icon="info" onDismiss={() => setNotice(null)} style={{ marginBottom: space.lg2 }}>
            {notice}
          </Callout>
        ) : null}

        {formError ? (
          <Touchable
            onLongPress={async () => {
              const ref = traceRef(formError)
              if (!ref) return
              await Clipboard.setStringAsync(String(ref))
              toast.ok(tr('common.copied'))
            }}
            feedback="none"
            noAutoHitSlop
            style={{ marginBottom: space.lg }}
          >
            <Callout
              tone="danger"
              actionLabel={needsHelp ? tr('auth.getHelp') : undefined}
              onAction={needsHelp ? () => router.push('/(auth)/sign-in-help') : undefined}
            >
              {errorText(formError)}
            </Callout>
          </Touchable>
        ) : null}

        <View style={{ gap: space.md }}>
          <FormField
            control={control}
            name="identifier"
            label={tr('auth.identifier')}
            icon="at"
            placeholder={tr('auth.identifierPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            keyboardType="email-address"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            editable={!busy}
          />
          <FormField
            ref={passwordRef}
            control={control}
            name="password"
            label={tr('auth.password')}
            icon="lock"
            placeholder="••••••••"
            secureTextEntry={!reveal}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            editable={!busy}
            action={{
              icon: reveal ? 'eyeOff' : 'eye',
              onPress: () => setReveal(r => !r),
              label: reveal ? tr('auth.hidePassword') : tr('auth.showPassword'),
            }}
          />
        </View>

        <Button
          label={busy ? tr('auth.signingIn') : tr('auth.signIn')}
          onPress={submit}
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={!canSubmit}
          style={{ marginTop: 22 }}
        />

        <Touchable
          onPress={() => router.push('/(auth)/sign-in-help')}
          feedback="dim"
          style={styles.helpLink}
        >
          <Text variant="subhead" tone="accent" align="center">{tr('auth.troubleSigningIn')}</Text>
        </Touchable>

        <View style={styles.dividerRow}>
          <Divider style={styles.flex} />
          <Text variant="footnote" tone="muted" align="center">{tr('auth.newHere')}</Text>
          <Divider style={styles.flex} />
        </View>

        <Button
          label={tr('auth.createAccount')}
          onPress={() => router.push('/(auth)/sign-up')}
          variant="secondary"
          size="lg"
          block
        />
      </View>
    </KeyboardAwareScrollView>
  )
}

const styles = StyleSheet.create({
  /* No horizontal padding and no top padding: the brand band is full-bleed and
     pays the status-bar inset itself. The form's own gutter lives on `column`. */
  content: { flexGrow: 1, paddingBottom: space.huge },
  /* Cap the column so the form does not sprawl on a tablet. */
  column: { width: '100%', maxWidth: 420, alignSelf: 'center', paddingHorizontal: space.xxl, paddingTop: 28 },
  helpLink: { paddingVertical: space.md2, alignSelf: 'center' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.lg2 },
  flex: { flex: 1 },
})
