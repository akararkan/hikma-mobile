/* =========================================================
   publishQueue — the app-wide upload queue (spec Part C).

   Binds the dependency-injected runner (lib/runner.ts) to the
   real device: MMKV storage, expo-network, the executors, and
   one runner per signed-in account. A job is only ever run by
   the runner of the account that created it, so an upload can
   never go out under a different account.
   ========================================================= */
import { storage } from '@/shared/storage/storage'
import * as Network from '@/shared/device/network'
import { createRunner, type EnqueueInput, type Runner, type RunnerEvent } from '../lib/runner.ts'
import { deserializeQueue, emptyQueue, pendingForAccount, queueKey, serializeQueue } from '../lib/queueReducer.ts'
import type { JobKind } from '../lib/jobMachine.ts'
import type { JobItem, PublishJob, QueueState } from '../lib/jobTypes.ts'
import { postExecutor, volatileExecutor, volatileRegistry, type VolatileRun, type VolatileRunCtx } from './executors'
import { isPersistable, type ResumeRecipe } from '../lib/recipe.ts'
import { publishJobsApi } from './publishJobsApi'
import { analytics } from './analytics'
import { formatEta, newEta, updateEta, type EtaLabel, type EtaState } from '../lib/progress.ts'

const WIFI_KEY = 'nibras_upload_wifi_only'

export const wifiOnly = (): boolean => storage.getItem(WIFI_KEY) === '1'
export function setWifiOnly(on: boolean) {
  storage.setItem(WIFI_KEY, on ? '1' : '0')
  /* The server cannot see the network, but it keeps the preference so another device agrees. */
  publishJobsApi.putPrefs({ uploadOnWifiOnly: on }).catch(() => {})
}

const uid = () => {
  const r = () => Math.random().toString(36).slice(2, 10)
  return `${Date.now().toString(36)}-${r()}${r()}`
}

const toInfo = (s: Network.NetworkState) => ({
  online: s.isConnected !== false && s.isInternetReachable !== false,
  wifi: s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET,
})

/** Volatile jobs live in memory only — they hold a closure that cannot be persisted. A job that ALSO carries a resume
 *  recipe (reel / story publishes) is persisted: after a kill the recipe, not the closure, finishes the upload. */
const isVolatile = (j: PublishJob) => {
  const pl = j.payload as { volatile?: boolean; resume?: unknown }
  return !!pl.volatile && !pl.resume
}

let runner: Runner | null = null
let boundAccount: string | null = null
let unsubscribe: (() => void) | null = null
const listeners = new Set<() => void>()
const eventListeners = new Set<(e: RunnerEvent) => void>()
const startedAt = new Map<string, number>()
const etaStates = new Map<string, EtaState>()
const etaLabels = new Map<string, EtaLabel | null>()

/** Update every uploading job's smoothed ETA from its confirmed bytes (called on each queue change). */
function refreshEtas(state: QueueState) {
  const now = Date.now()
  for (const id of Object.keys(state.jobs)) {
    const j = state.jobs[id]
    if (j.state !== 'UPLOADING') { etaStates.delete(id); if (etaLabels.get(id)) etaLabels.set(id, null); continue }
    const confirmed = j.items.reduce((n, i) => n + i.bytesConfirmed, 0)
    const total = j.items.reduce((n, i) => n + i.bytesTotal, 0)
    const prev = etaStates.get(id)
    const next = prev ? updateEta(prev, now, confirmed, total) : newEta(now, confirmed)
    etaStates.set(id, next)
    const label = formatEta(next.eta)
    const old = etaLabels.get(id) ?? null
    // keep the object identity while the visible value is unchanged, so subscribers do not re-render for nothing
    if (!(old && label && old.unit === label.unit && old.value === label.value) && !(old == null && label == null)) etaLabels.set(id, label)
  }
}

function buildRunner(accountId: string): Runner {
  return createRunner({
    accountId,
    now: () => Date.now(),
    rand: () => Math.random(),
    uid,
    sleep: (ms, signal) => new Promise((res, rej) => {
      const t = setTimeout(res, ms)
      signal?.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('Aborted'), { name: 'AbortError' })) }, { once: true })
    }),
    load: a => deserializeQueue(storage.getItem(queueKey(a)), a),
    save: (a, s) => {
      const persistable: QueueState = {
        jobs: Object.fromEntries(Object.entries(s.jobs).filter(([, j]) => !isVolatile(j))),
        order: s.order.filter(id => s.jobs[id] && !isVolatile(s.jobs[id])),
      }
      storage.setItem(queueKey(a), serializeQueue(persistable, a))
    },
    network: {
      get: async () => toInfo(await Network.getNetworkStateAsync()),
      subscribe: cb => { const sub = Network.addNetworkStateListener(s => cb(toInfo(s))); return () => sub.remove() },
    },
    executors: {
      POST: postExecutor,
      STORY: volatileExecutor, REEL: volatileExecutor, HIGHLIGHT: volatileExecutor,
      AVATAR: volatileExecutor, COVER: volatileExecutor, CHAT_ATTACHMENT: volatileExecutor,
    },
    onCancel: job => {
      const execId = (job.payload as { execId?: string }).execId
      if (execId) volatileRegistry.delete(execId)
      if (job.serverJobId) publishJobsApi.cancel(job.serverJobId).catch(() => {})
    },
    emit: e => {
      if (e.type === 'state') {
        if (e.to === 'PREPARING' && !startedAt.has(e.job.id)) startedAt.set(e.job.id, Date.now())
        if (e.to === 'PUBLISHED' || e.to === 'MODERATION_PENDING') analytics.jobState(e.to, Date.now() - (startedAt.get(e.job.id) ?? Date.now()))
        if (e.to === 'FAILED_FINAL' || e.to === 'FAILED_RETRYABLE' || e.to === 'REJECTED') analytics.jobFailed(e.job.failCode || e.job.rejectionCode || e.to)
      }
      for (const l of eventListeners) l(e)
    },
    wifiOnly,
  })
}

export const publishQueue = {
  /** Bind to the signed-in account (null on sign-out). Jobs stay persisted; nothing runs under another account. */
  async bind(accountId: string | null): Promise<void> {
    if (accountId === boundAccount) return
    unsubscribe?.(); unsubscribe = null
    runner?.stop(); runner = null
    boundAccount = accountId
    if (accountId) {
      runner = buildRunner(accountId)
      unsubscribe = runner.subscribe(() => { refreshEtas(runner!.getState()); for (const l of listeners) l() })
      await runner.start()
    }
    for (const l of listeners) l()
  },
  account: () => boundAccount,
  getState: (): QueueState => runner?.getState() ?? emptyQueue(),
  subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } },
  onEvent(cb: (e: RunnerEvent) => void) { eventListeners.add(cb); return () => { eventListeners.delete(cb) } },
  etaOf: (id: string): EtaLabel | null => etaLabels.get(id) ?? null,
  newKey: (kind: string) => `${kind.toLowerCase()}-${uid()}`,

  enqueue(input: EnqueueInput) {
    if (!runner) return null
    const r = runner.enqueue(input)
    if (!r.duplicate) analytics.jobCreated(input.kind, input.items.length)
    return r
  },

  /**
   * Mirror an upload that a screen already knows how to perform. The screen keeps its own request code and hands
   * it over as a closure; the tracker shows progress, retry and cancel. In-memory only (cannot resume after a kill).
   */
  runVolatile(spec: {
    kind: Exclude<JobKind, 'POST'>
    label: string
    thumbUri?: string | null
    items?: Pick<JobItem, 'id' | 'uri' | 'mediaKind' | 'bytesTotal'>[]
    run: VolatileRun
    /** Makes the job survive a force-quit: the multipart parts to resend (lib/recipe.ts). Ignored unless every file is local. */
    resume?: ResumeRecipe | null
  }) {
    if (!runner) return null
    const execId = uid()
    volatileRegistry.set(execId, spec.run)
    const resume = spec.resume && isPersistable(spec.resume) ? spec.resume : null
    const r = runner.enqueue({
      kind: spec.kind, idempotencyKey: `vol-${execId}`, label: spec.label, thumbUri: spec.thumbUri ?? null,
      items: (spec.items ?? []).map(i => ({ ...i, name: undefined, mime: undefined })),
      payload: resume ? { volatile: true, execId, resume } : { volatile: true, execId },
    })
    analytics.jobCreated(spec.kind, spec.items?.length ?? 0)
    return r
  },

  /**
   * Mirror an upload that something else DRIVES (a chat attachment: the thread owns the request, the retry and the
   * bubble). The tracker shows its progress and a Cancel; the owner reports progress / phase / the end. A mirrored
   * failure is FINAL on purpose — retrying belongs to the owner's own UI, never to a second copy of the upload.
   */
  mirror(spec: {
    kind: Exclude<JobKind, 'POST'>
    label: string
    thumbUri?: string | null
    bytesTotal?: number
    /** The tracker's Cancel was pressed: stop the owner's request. */
    onCancel?: () => void
  }): Mirror {
    const ext = createExternal()
    const queued = this.runVolatile({
      kind: spec.kind, label: spec.label, thumbUri: spec.thumbUri ?? null,
      items: spec.bytesTotal ? [{ id: 'file', uri: '', mediaKind: 'FILE', bytesTotal: Math.max(1, spec.bytesTotal) }] : [],
      run: ctx => ext.attach(ctx, spec.onCancel),
    })
    return {
      tracked: !!queued,
      progress: f => ext.progress(f),
      phase: p => ext.phase(p),
      succeed: id => ext.settle({ ok: true, targetId: id ?? null }),
      fail: e => ext.settle({ ok: false, error: e }),
    }
  },

  /**
   * Run an upload a screen awaits (an avatar, a cover): the tracker mirrors it AND the caller gets the result back as
   * before. If the queue is not running the closure simply runs here, so the screen behaves exactly as it always did.
   * The closure keeps its own side effects (setUser…): a Retry from the tracker re-runs them.
   */
  async runTracked<T>(spec: {
    kind: Exclude<JobKind, 'POST'>
    label: string
    thumbUri?: string | null
    bytesTotal?: number
    run: (ctx: VolatileRunCtx) => Promise<T>
  }): Promise<T> {
    let out: T | undefined
    let settle!: { resolve: (v: T) => void; reject: (e: unknown) => void }
    const done = new Promise<T>((resolve, reject) => { settle = { resolve, reject } })
    const queued = this.runVolatile({
      kind: spec.kind, label: spec.label, thumbUri: spec.thumbUri ?? null,
      items: spec.bytesTotal ? [{ id: 'file', uri: '', mediaKind: 'IMAGE', bytesTotal: Math.max(1, spec.bytesTotal) }] : [],
      run: async ctx => {
        try { out = await spec.run(ctx); settle.resolve(out as T) } catch (e) { settle.reject(e); throw e }
        return undefined
      },
    })
    if (!queued) return spec.run({ signal: new AbortController().signal, onProgress: () => {}, phase: () => {} })
    return done
  },

  pause: (id: string) => runner?.pause(id),
  resume: (id: string) => runner?.resume(id),
  cancel: (id: string) => runner?.cancel(id),
  retry: (id: string) => runner?.retry(id),
  dismiss: (id: string) => runner?.dismiss(id),
  reopen: (id: string) => runner?.reopen(id),
  get: (id: string) => runner?.get(id),

  /** Unfinished uploads that would still go out for this account (the sign-out guard). */
  pendingFor: (accountId: string): PublishJob[] => pendingForAccount(runner ? runner.getState() : emptyQueue(), accountId),
  /** Cancel everything unfinished (sign-out → "Discard"). */
  cancelAll(accountId: string) {
    for (const j of pendingForAccount(this.getState(), accountId)) runner?.cancel(j.id)
  },
}

/* ---------- Mirror: an externally driven job ---------- */

export interface Mirror {
  /** false when the queue is not running (signed out): every call below is then a harmless no-op. */
  tracked: boolean
  progress(fraction: number): void
  phase(p: 'COMPRESSING' | 'UPLOADING' | 'PROCESSING'): void
  succeed(targetId?: string | null): void
  fail(error: unknown): void
}

type Settled = { ok: true; targetId: string | null } | { ok: false; error: unknown }

/** Buffers whatever the owner reports before the runner has started the job, then replays it. */
function createExternal() {
  let ctx: VolatileRunCtx | null = null
  let lastProgress = 0
  let lastPhase: 'COMPRESSING' | 'UPLOADING' | 'PROCESSING' | null = null
  let settled: Settled | null = null
  let wake: ((s: Settled) => void) | null = null
  return {
    progress(f: number) { lastProgress = Math.max(lastProgress, Math.min(1, Math.max(0, f))); ctx?.onProgress(lastProgress) },
    phase(p: 'COMPRESSING' | 'UPLOADING' | 'PROCESSING') { lastPhase = p; ctx?.phase(p) },
    settle(s: Settled) { if (settled) return; settled = s; wake?.(s) },
    attach(c: VolatileRunCtx, onCancel?: () => void): Promise<{ targetId?: string | null }> {
      ctx = c
      if (lastPhase) c.phase(lastPhase)
      if (lastProgress > 0) c.onProgress(lastProgress)
      return new Promise((resolve, reject) => {
        const finish = (s: Settled) => {
          if (s.ok) { resolve({ targetId: s.targetId }); return }
          const e = (s.error ?? {}) as { name?: string; code?: string; message?: string }
          if (e.name === 'AbortError') { reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })); return }
          reject(Object.assign(new Error(e.message || 'The upload did not finish.'), { status: 400, code: e.code || 'UPLOAD_FAILED' }))
        }
        c.signal.addEventListener('abort', () => { try { onCancel?.() } catch { /* the owner's cancel must not throw into the runner */ } reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })) }, { once: true })
        if (settled) finish(settled); else wake = finish
      })
    },
  }
}
