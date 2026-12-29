import React from 'react'
/** useSyncExternalStore for a (subscribe, getSnapshot) pair — the stores in services/ are plain modules. */
export function useStore<T>(subscribe: (cb: () => void) => () => void, getSnapshot: () => T): T {
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
