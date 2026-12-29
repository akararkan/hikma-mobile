/* "This content isn't available": the one screen for the shop, store and product links (the app has no shop yet) and for anything hidden. */
import React from 'react'
import { Screen } from '@/shared/ui'
import { UnavailablePlate } from '../components/UnavailablePlate'

export default function UnavailableScreen() {
  return (
    <Screen background="plain" edges={['top', 'bottom']}>
      <UnavailablePlate />
    </Screen>
  )
}
