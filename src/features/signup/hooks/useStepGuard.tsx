/* The step guard as a hook: a screen asks "may I be drawn?" and, when not, renders the <Redirect> this returns. */
import React from 'react'
import { Redirect, type Href } from 'expo-router'
import { guard, type IdentityStep } from '../lib/flow'
import { useSignup } from '../state/SignupContext'

/** `null` when the screen may draw; otherwise a <Redirect> to where the person belongs (never a finished step). */
export function useStepGuard(step: IdentityStep): React.ReactElement | null {
  const { snapshot } = useSignup()
  const g = guard(step, snapshot)
  return g.allowed ? null : <Redirect href={g.redirect as Href} />
}
