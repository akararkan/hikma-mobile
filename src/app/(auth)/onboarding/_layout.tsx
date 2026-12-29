/* =========================================================
   First-run onboarding.

   Every step here runs with a LIVE session — register returns
   one — so these screens are authenticated even though they
   sit inside the (auth) group, which is where the flow starts
   and where the user can still be dropped back to sign-in if
   the session dies mid-setup.

   Each step owns its own header because each has a different
   Skip affordance, so this is only the stack.
   ========================================================= */
import React from 'react'
import { Stack } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'

export default function OnboardingLayout() {
  const t = useTheme()
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: t.colors.bg },
        animation: t.prefs.reducedMotion ? 'none' : 'slide_from_right',
        animationDuration: 240,
        /* Every step is skippable forward, never backward: a swipe back into
           a step the user already completed would re-run its write. */
        gestureEnabled: false,
      }}
    />
  )
}
