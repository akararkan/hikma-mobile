import React from 'react'
import { space } from '@/shared/theme/tokens'
import { Header, Text, Touchable } from '@/shared/ui'

/* The shared chrome of every onboarding step. Lives with the auth feature
   rather than in the route layout: everything in src/app is a route. */
export function OnboardingHeader({ onSkip, label = 'Skip' }: { onSkip?: () => void; label?: string }) {
  return (
    <Header
      border={false}
      titleNode={
        onSkip ? (
          <Touchable onPress={onSkip} feedback="dim" style={{ alignSelf: 'flex-end', paddingHorizontal: space.md, paddingVertical: space.sm }}>
            <Text variant="subhead" tone="accent" align="ui">{label}</Text>
          </Touchable>
        ) : <></>
      }
    />
  )
}
