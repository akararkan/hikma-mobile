/* React bindings for the update engine. */
import React from 'react'
import type { Level } from '@nibras/update-core'
import { toast } from '@/shared/ui'
import { useUpdateText } from '../lib/useUpdateText'
import { getUpdateRuntime, type UpdateRuntime } from '../lib/runtime'
import type { UpdateUi } from '../lib/engine'
import type { DownloadState } from '../lib/androidUpdate'

const NONE: UpdateUi = { mode: 'none', decision: null, policy: null, nudge: null, installed: '', canOpenStore: false }
const subscribeNone = () => () => {}
const getNone = () => NONE

/** The update runtime (null on web), once. */
export function useUpdateRuntime(): UpdateRuntime | null {
  return React.useMemo(() => getUpdateRuntime(), [])
}

/** What the engine says to show right now. */
export function useUpdateUi(): UpdateUi {
  const rt = useUpdateRuntime()
  return React.useSyncExternalStore(rt ? rt.engine.subscribe : subscribeNone, rt ? rt.engine.getUi : getNone, rt ? rt.engine.getUi : getNone)
}

const IDLE: DownloadState = { phase: 'idle', percent: 0 }
/** The Android flexible download (idle / downloading n% / downloaded). Idle everywhere else. */
export function useAndroidDownload(): DownloadState {
  const rt = useUpdateRuntime()
  return React.useSyncExternalStore(
    rt ? rt.android.subscribe : subscribeNone,
    rt ? rt.android.getDownload : () => IDLE,
    rt ? rt.android.getDownload : () => IDLE,
  )
}

/** The Update button: starts the flow, shows "Opening…" for at most two seconds, and says so when the store could not be opened. */
export function useStartUpdate(): { start: (level: Level) => Promise<void>; opening: boolean } {
  const rt = useUpdateRuntime()
  const { t } = useUpdateText()
  const [opening, setOpening] = React.useState(false)
  const busy = React.useRef(false)
  const alive = React.useRef(true)
  React.useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const start = React.useCallback(async (level: Level) => {
    if (!rt || busy.current) return
    busy.current = true
    setOpening(true)
    const timer = setTimeout(() => { if (alive.current) setOpening(false) }, 2000)
    try {
      const out = await rt.startUpdate(level)
      if (out.kind === 'store' && (out.result === 'failed' || out.result === 'unavailable')) toast.error(t('update.storeFail'))
    } catch {
      toast.error(t('update.storeFail'))
    } finally {
      clearTimeout(timer)
      busy.current = false
      if (alive.current) setOpening(false)
    }
  }, [rt, t])
  return { start, opening }
}
