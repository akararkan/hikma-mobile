/* React side of the busy port: `useBusy('camera', true)` in a screen that is the camera. */
import React from 'react'
import { Keyboard } from 'react-native'
import { pushBusy, type BusyReason } from './busyPort'
import { registerDraftFlusher } from './draftPort'

/** Busy for as long as the component is mounted and `active` is true. */
export function useBusy(reason: BusyReason, active: boolean = true): void {
  React.useEffect(() => {
    if (!active) return
    return pushBusy(reason)
  }, [reason, active])
}

/**
 * A composer (post, comment, chat): busy ('typing') while it holds unsent text OR the keyboard is open while it is
 * mounted (docs/update/BRIEF.md 4.8). `flush` saves its text into its own draft store just before a forced update
 * screen covers it; it always runs the latest closure.
 */
export function useComposerBusy(hasText: boolean, flush?: () => void): void {
  const [keyboard, setKeyboard] = React.useState(false)
  React.useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  useBusy('typing', hasText || keyboard)
  const latest = React.useRef(flush)
  latest.current = flush
  React.useEffect(() => registerDraftFlusher(() => latest.current?.()), [])
}
