/* =========================================================
   The soft nudge (docs/guest/BRIEF.md 4.5): the gate sheet with
   `gate.nudge`, opened by the reel counter and never on launch, on
   the first scroll or on a timer. Playback resumes when it closes.
   Closing it counts as a dismissal (the back-off after 3 of them
   lives in lib/nudgeStore.ts); the counters stay on the device.
   ========================================================= */
import React from 'react'
import { GateSheet } from './GateSheet'

export function NudgeSheet({ visible, onSignup, onLogin, onLater }: {
  visible: boolean
  onSignup: () => void
  onLogin: () => void
  onLater: () => void
}) {
  return <GateSheet visible={visible} copy="gate.nudge" onSignup={onSignup} onLogin={onLogin} onLater={onLater} />
}
