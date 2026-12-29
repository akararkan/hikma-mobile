/* A screen in the middle of a call asks the frame to hold Back (header and hardware), so the flow never leaves a half-made step behind. */
import React from 'react'

export interface Chrome { lockBack(locked: boolean): void }
export const ChromeContext = React.createContext<Chrome>({ lockBack: () => {} })

/** `useBackLock(busy)`: while `busy` is true, Back and the close button do nothing. */
export function useBackLock(busy: boolean): void {
  const { lockBack } = React.useContext(ChromeContext)
  React.useEffect(() => {
    lockBack(busy)
    return () => lockBack(false)
  }, [busy, lockBack])
}
