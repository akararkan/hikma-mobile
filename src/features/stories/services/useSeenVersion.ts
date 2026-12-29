/* A number that changes whenever a story frame or ring is marked seen, so the
   rail and the hub redraw their rings under the finger instead of on focus. */
import React from 'react'
import { getSeenVersion, subscribeSeen } from '@/features/stories/services/storySeen'

export function useSeenVersion(): number {
  return React.useSyncExternalStore(subscribeSeen, getSeenVersion, getSeenVersion)
}
