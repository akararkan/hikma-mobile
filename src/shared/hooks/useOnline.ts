/* Reactive connectivity — the same signal TanStack Query uses to pause and
   resume queries (see shared/query/client.ts), exposed to components. */
import React from 'react'
import { onlineManager } from '@tanstack/react-query'

export function useOnline(): boolean {
  return React.useSyncExternalStore(
    cb => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
    () => true,
  )
}
