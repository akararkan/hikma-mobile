/* =========================================================
   Android: Google Play in-app updates, FAIL-SOFT
   (docs/update/BRIEF.md 4.5).

   The native side is the small own module modules/app-update
   (Kotlin, Play Core app-update). THIS file is its JS face, and it is
   written so that a missing native module (the JS runs before the
   native rebuild, a dev client built earlier, iOS, web, the tests) is
   not an error: every call answers 'unavailable', the store state is
   `unknown`, and the update goes through the store link path.

   Play's own priority number and staleness days are NOT read. The
   server policy is the single source of truth.

   The native module is injected, so the rules are tested with a fake.
   ========================================================= */
import type { PlayStatus } from './storeState'

export type NativeResult = 'accepted' | 'cancelled' | 'failed'

/** What modules/app-update exposes (see modules/app-update/index.ts and the Kotlin class). */
export interface NativeAppUpdate {
  getUpdateInfo(): Promise<{
    availability: 'none' | 'available' | 'in_progress' | 'unknown'
    installStatus: 'none' | 'pending' | 'downloading' | 'downloaded' | 'installing' | 'installed' | 'failed' | 'canceled' | 'unknown'
    immediateAllowed: boolean
    flexibleAllowed: boolean
  }>
  startFlexible(): Promise<NativeResult>
  startImmediate(): Promise<NativeResult>
  completeUpdate(): Promise<void>
  addListener(event: 'onUpdateProgress' | 'onUpdateDownloaded' | 'onUpdateFailed', cb: (e: { bytesDownloaded?: number; totalBytes?: number }) => void): { remove(): void }
}

type NativeInfo = Awaited<ReturnType<NativeAppUpdate['getUpdateInfo']>>

export interface PlayCheck {
  readonly status: PlayStatus
  readonly immediateAllowed: boolean
  readonly flexibleAllowed: boolean
  /** A flexible download finished and waits for "Restart". */
  readonly downloaded: boolean
  /** An immediate update was started and not finished (resume it). */
  readonly inProgress: boolean
}
export const PLAY_UNAVAILABLE: PlayCheck = { status: 'unavailable', immediateAllowed: false, flexibleAllowed: false, downloaded: false, inProgress: false }

export type DownloadPhase = 'idle' | 'downloading' | 'downloaded' | 'failed'
export interface DownloadState { readonly phase: DownloadPhase; readonly percent: number }
const IDLE: DownloadState = { phase: 'idle', percent: 0 }

export const PLAY_TIMEOUT_MS = 3000

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>(resolve => {
    const timer = setTimeout(() => resolve(fallback), ms)
    p.then(v => { clearTimeout(timer); resolve(v) }, () => { clearTimeout(timer); resolve(fallback) })
  })
}

export function createAndroidUpdate(native: NativeAppUpdate | null, timeoutMs: number = PLAY_TIMEOUT_MS) {
  let download: DownloadState = IDLE
  const listeners = new Set<() => void>()
  const set = (d: DownloadState): void => {
    if (d.phase === download.phase && d.percent === download.percent) return
    download = d
    for (const l of [...listeners]) { try { l() } catch { /* a bad listener must not stop the rest */ } }
  }

  let attached = false
  const attach = (): void => {
    if (attached || !native) return
    attached = true
    try {
      native.addListener('onUpdateProgress', e => {
        const done = Number(e?.bytesDownloaded), total = Number(e?.totalBytes)
        const pct = total > 0 && done >= 0 ? Math.max(0, Math.min(99, Math.floor((done / total) * 100))) : 0
        set({ phase: 'downloading', percent: pct })
      })
      native.addListener('onUpdateDownloaded', () => set({ phase: 'downloaded', percent: 100 }))
      native.addListener('onUpdateFailed', () => set({ phase: 'failed', percent: 0 }))
    } catch { /* events are a nicety: without them the foreground resume still finds a finished download */ }
  }
  attach()

  async function info(): Promise<PlayCheck> {
    if (!native) return PLAY_UNAVAILABLE
    const r = await withTimeout<NativeInfo | null>(native.getUpdateInfo(), timeoutMs, null)
    if (!r || typeof r !== 'object') return PLAY_UNAVAILABLE
    const downloaded = r.installStatus === 'downloaded'
    const inProgress = r.availability === 'in_progress'
    const status: PlayStatus = r.availability === 'available' || inProgress || downloaded ? 'available' : r.availability === 'none' ? 'none' : 'unavailable'
    return {
      status,
      immediateAllowed: r.immediateAllowed === true && status === 'available',
      flexibleAllowed: r.flexibleAllowed === true && status === 'available',
      downloaded,
      inProgress,
    }
  }

  async function start(kind: 'startFlexible' | 'startImmediate'): Promise<NativeResult | 'unavailable'> {
    if (!native) return 'unavailable'
    try {
      const r = await native[kind]()
      if (r === 'accepted' && kind === 'startFlexible') set({ phase: 'downloading', percent: 0 })
      return r === 'accepted' || r === 'cancelled' ? r : 'failed'
    } catch { return 'failed' }
  }

  return {
    info,
    startFlexible: () => start('startFlexible'),
    startImmediate: () => start('startImmediate'),
    /** "Restart": install the downloaded update (the app restarts). */
    async complete(): Promise<boolean> {
      if (!native) return false
      try { await native.completeUpdate(); return true } catch { return false }
    },
    /** On every return to the foreground (BRIEF 4.5 "Resume"): a finished flexible download shows Restart again; an unfinished immediate update is resumed. */
    async resume(): Promise<PlayCheck> {
      const c = await info()
      if (c.downloaded) set({ phase: 'downloaded', percent: 100 })
      else if (c.inProgress) void start('startImmediate')
      return c
    },
    getDownload: (): DownloadState => download,
    subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } },
    dismissDownloaded(): void { if (download.phase === 'downloaded') set(IDLE) },
    isNative: (): boolean => native !== null,
  }
}
export type AndroidUpdate = ReturnType<typeof createAndroidUpdate>
