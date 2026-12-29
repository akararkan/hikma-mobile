/* A Callout that is announced when it appears (the shared Callout is silent to a screen reader on its own). */
import React from 'react'
import { View } from 'react-native'
import { Callout, type CalloutProps } from '@/shared/ui'

export function Notice(props: CalloutProps) {
  return (
    <View accessibilityLiveRegion="polite" accessible={false}>
      <Callout {...props} />
    </View>
  )
}
