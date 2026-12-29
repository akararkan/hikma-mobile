/* The process-wide engine gate (see lib/engineGate.ts). One instance, so every
   screen agrees on whether v2 is available. */
import React from 'react'
import { createEngineGate } from '../lib/engineGate'

export const engineGate = createEngineGate()

/** Re-renders when the gate opens or closes; true = use the v2 engine. */
export function useEngineOn(): boolean {
  /* The snapshot is the gate's version counter: it changes exactly when the
     gate opens or closes, which is when this hook's answer can change. */
  React.useSyncExternalStore(engineGate.subscribe, engineGate.version, engineGate.version)
  return engineGate.isOn()
}
