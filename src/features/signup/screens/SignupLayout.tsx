/* =========================================================
   Create account: the frame around steps 1 to 6.

   Drawn once, here, so the screens render only their bodies:
     - the header: Back, "Step n of 11", and a close button;
     - Back and Android's hardware Back, which follow the FLOW
       (lib/flow.ts backRoute), never the navigation stack: every
       move is a replace, so a finished step is never re-entered
       and a swipe cannot undo a call that already happened;
     - the two questions Back can need to ask first ("Leave
       sign-up?" and "Use a different number?").

   The provider lives here because its lifetime is the flow's.
   Leaving does NOT delete the server session: the id stays in the
   keychain, so coming back within the hour resumes where it stopped.
   ========================================================= */
import React from 'react'
import { BackHandler } from 'react-native'
import { Redirect, Stack, usePathname, useRouter, type Href } from 'expo-router'
import { useAuthGate } from '@/shared/session/AuthContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { ConfirmSheet, Header, Screen, useSheetState } from '@/shared/ui'
import { StepProgress } from '../components/StepProgress'
import { backRoute, positionOf, type IdentityStep } from '../lib/flow'
import { ONBOARDING_ROUTES, positionOfStep, stepBefore, stepOfPathname } from '../lib/onboardingFlow'
import { useSignupText } from '../lib/useSignupText'
import { ChromeContext } from '../state/chrome'
import { SignupProvider, useSignup } from '../state/SignupContext'

const SIGN_IN = '/(auth)/sign-in' as Href

/** The step a path belongs to, or null for the terminal screen. */
function stepOfPath(pathname: string): IdentityStep | 'blocked' {
  if (pathname.endsWith('/code')) return 'otp'
  if (pathname.endsWith('/name')) return 'name'
  if (pathname.endsWith('/birthday')) return 'birthday'
  if (pathname.endsWith('/username')) return 'username'
  if (pathname.endsWith('/password')) return 'secure'
  if (pathname.endsWith('/blocked')) return 'blocked'
  return 'phone'
}

export default function SignupLayout() {
  return (
    <SignupProvider>
      <Frame />
    </SignupProvider>
  )
}

function Frame() {
  const t = useTheme()
  const router = useRouter()
  const pathname = usePathname()
  const { t: tr } = useSignupText()
  const { snapshot, changeNumber } = useSignup()
  const step = stepOfPath(pathname)
  /* Steps 7 to 11 run with a live account: no "Leave sign-up?", no close button; Back goes to the step before. */
  const later = stepOfPathname(pathname)
  const gate = useAuthGate()
  const leave = useSheetState()
  const change = useSheetState()
  const [locked, setLocked] = React.useState(false)
  const chrome = React.useMemo(() => ({ lockBack: setLocked }), [])

  const goSignIn = React.useCallback(() => { leave.close(); router.replace(SIGN_IN) }, [leave, router])

  /** Back (header and hardware) and the close button. Returns true: the press is handled here. */
  const back = React.useCallback((): boolean => {
    if (locked) return true
    if (later) {
      const before = stepBefore(later)
      if (before) router.replace(ONBOARDING_ROUTES[before] as Href)
      return true                                      // the first of them has nothing behind it: identity is finished for good
    }
    if (step === 'blocked') { router.replace(SIGN_IN); return true }
    if (step === 'phone') {
      /* Nothing to lose before a code is sent; after that, ask. */
      if (snapshot.codeSent || snapshot.hasSession) leave.open()
      else router.replace(SIGN_IN)
      return true
    }
    if (step === 'name') { change.open(); return true }          // behind it is the code step, already used: Back means a different number
    const to = backRoute(step)
    if (to) router.replace(to as Href)
    return true
  }, [change, later, leave, locked, router, snapshot.codeSent, snapshot.hasSession, step])

  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back)
    return () => sub.remove()
  }, [back])

  const total = positionOf('phone').total
  const showChrome = step !== 'blocked'

  /* A session that dies in the middle of steps 7 to 11 has nowhere to go but back to the door (every step writes to the account). */
  if (later && gate === 'deny') return <Redirect href={SIGN_IN} />

  return (
    <ChromeContext.Provider value={chrome}>
      <Screen>
        <Header
          border={false}
          titleNode={later ? <StepProgress n={positionOfStep(later).n} total={total} /> : showChrome ? <StepProgress n={positionOf(step as IdentityStep).n} total={total} /> : undefined}
          back={later ? (stepBefore(later) ? back : undefined) : showChrome ? back : undefined}
          actions={later ? [] : showChrome ? [{ icon: 'close', onPress: () => { if (!locked) leave.open() }, label: tr('signup.cancel') }] : []}
        />
        <Stack
          screenOptions={{
            headerShown: false,
            gestureEnabled: false,
            contentStyle: { backgroundColor: t.colors.bg },
            animation: t.prefs.reducedMotion ? 'none' : t.isRTL ? 'slide_from_left' : 'slide_from_right',
            animationDuration: 240,
          }}
        />
        <ConfirmSheet
          visible={leave.visible}
          onClose={leave.close}
          title={tr('signup.leave.title')}
          message={tr('signup.leave.message')}
          confirmLabel={tr('signup.leave.confirm')}
          cancelLabel={tr('signup.leave.stay')}
          onConfirm={goSignIn}
        />
        <ConfirmSheet
          visible={change.visible}
          onClose={change.close}
          title={tr('signup.change.title')}
          message={tr('signup.change.message')}
          confirmLabel={tr('signup.change.confirm')}
          cancelLabel={tr('signup.change.stay')}
          onConfirm={() => { change.close(); void changeNumber().then(() => router.replace('/(auth)/sign-up' as Href)) }}
        />
      </Screen>
    </ChromeContext.Provider>
  )
}
