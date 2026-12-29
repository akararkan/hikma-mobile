/* =========================================================
   Publish runner — the queue's engine, dependency-injected.

   No React Native, no storage, no network libraries in here:
   everything the runner needs from the outside world arrives
   through `RunnerDeps`, so the same code is driven by fakes
   under `node --test` and by the real device APIs in the app.

   One job runs at a time per account. The lifecycle is the
   §5.3 state machine; every transition goes through the
   reducer, which refuses illegal ones. A kill leaves jobs
   persisted as PAUSED(RESTART) and `start()` resumes them.
   ========================================================= */
import { ACTIVE, JOB_KINDS, RUNNING, resumeTarget } from './jobMachine.ts'
import type { JobKind, JobState } from './jobMachine.ts'
import type { JobItem, PublishJob, QueueState } from './jobTypes.ts'
import { emptyQueue, findByKey, normalizeAfterRestart, reduce } from './queueReducer.ts'
import type { QueueAction, ReduceMeta } from './queueReducer.ts'
import { backoffMs, overallProgress, shouldGiveUp, RETRY } from './progress.ts'
import { classifyJobError } from './errors.ts'
import type { Classified } from './errors.ts'

export interface NetworkInfo { online: boolean; wifi: boolean }

export interface ExecOutcome {
  /** Where the job ended up from the client's point of view. */
  state: 'PUBLISHED' | 'MODERATION_PENDING' | 'PROCESSING'
  targetId?: string | null
  serverJobId?: string | null
}

export interface ExecContext {
  job: PublishJob
  signal: AbortSignal
  /** Move the job to a working phase (PREPARING → COMPRESSING → UPLOADING → PROCESSING). */
  phase(to: 'PREPARING' | 'COMPRESSING' | 'UPLOADING' | 'PROCESSING'): void
  /** Patch one item's progress (confirmed bytes, compress fraction, upload ids…). */
  item(itemId: string, patch: Partial<JobItem>): void
  /** Patch job-level fields (serverJobId, targetId, payload…). */
  patch(patch: Partial<PublishJob>): void
  /** Fresh copy of the job from the queue (an executor re-reads after a phase change). */
  current(): PublishJob | undefined
}

export type Executor = (ctx: ExecContext) => Promise<ExecOutcome>

export type RunnerEvent =
  | { type: 'state'; job: PublishJob; from: JobState; to: JobState }
  | { type: 'progress'; job: PublishJob; pct: number }
  | { type: 'enqueued'; job: PublishJob; duplicate: boolean }
  | { type: 'rejected-transition'; id: string; reason: string }

export interface RunnerDeps {
  accountId: string
  now(): number
  rand(): number
  uid(): string
  /** Resolves after `ms`, or rejects with an AbortError if the signal fires first. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>
  load(accountId: string): QueueState
  save(accountId: string, state: QueueState): void
  network: {
    get(): Promise<NetworkInfo>
    subscribe(cb: (n: NetworkInfo) => void): () => void
  }
  executors: Partial<Record<JobKind, Executor>>
  /** Tell the server a job was cancelled (best-effort). */
  onCancel?(job: PublishJob): Promise<void> | void
  emit?(e: RunnerEvent): void
  /** The Wi-Fi-only setting, read at the moment a job is about to start (off by default). */
  wifiOnly?(): boolean
  maxConcurrent?: number
  /** Schedule `fn` after `ms`; returns a canceller. Defaults to setTimeout (tests inject a manual clock). */
  timer?(fn: () => void, ms: number): () => void
}

export interface EnqueueInput {
  kind: JobKind
  /** One key per create flow. A second Share tap resolves to the same job. */
  idempotencyKey: string
  label: string
  items: (Omit<JobItem, 'bytesConfirmed' | 'state' | 'position'> & Partial<Pick<JobItem, 'bytesConfirmed' | 'state'>>)[]
  payload: Record<string, unknown>
  thumbUri?: string | null
  draftId?: string | null
  /** false → leave as DRAFT (rare; the flow normally starts immediately). */
  autoStart?: boolean
}

export interface Runner {
  start(): Promise<void>
  stop(): void
  enqueue(input: EnqueueInput): { id: string; duplicate: boolean }
  pause(id: string): void
  resume(id: string): void
  cancel(id: string): void
  retry(id: string): void
  /** REJECTED / FAILED_FINAL → CANCELLED and gone from the queue. */
  dismiss(id: string): void
  /** FAILED_FINAL / REJECTED → DRAFT so the user can edit (Trim, remove the item) and Share again. */
  reopen(id: string): PublishJob | undefined
  getState(): QueueState
  get(id: string): PublishJob | undefined
  subscribe(cb: () => void): () => void
  /** Wait until nothing is running or queued to run (tests, shutdown). */
  idle(): Promise<void>
}

const isRunning = (s: JobState) => (RUNNING as readonly string[]).includes(s)

export function createRunner(deps: RunnerDeps): Runner {
  let state: QueueState = emptyQueue()
  let started = false
  let stopped = false
  let net: NetworkInfo = { online: true, wifi: true }
  let unsubNet: (() => void) | null = null
  const listeners = new Set<() => void>()
  const running = new Map<string, AbortController>()
  const abortWhy = new Map<string, 'USER_PAUSE' | 'CANCEL' | 'NETWORK' | 'WIFI_ONLY' | 'STOP'>()
  const timers = new Map<string, () => void>()
  const max = Math.max(1, deps.maxConcurrent ?? 1)
  let pumping = false
  let again = false
  const idleWaiters: (() => void)[] = []

  const notify = () => { for (const l of listeners) l() }
  const emit = (e: RunnerEvent) => deps.emit?.(e)

  function dispatch(a: QueueAction): ReduceMeta {
    const meta: ReduceMeta = {}
    const before = a.type === 'TRANSITION' ? state.jobs[a.id]?.state : undefined
    state = reduce(state, a, meta)
    if (meta.rejected && a.type === 'TRANSITION') emit({ type: 'rejected-transition', id: a.id, reason: meta.rejected })
    if (a.type === 'TRANSITION' && before && state.jobs[a.id] && before !== state.jobs[a.id].state) {
      emit({ type: 'state', job: state.jobs[a.id], from: before, to: state.jobs[a.id].state })
    }
    return meta
  }

  function persist() {
    try { deps.save(deps.accountId, state) } catch { /* storage full / unavailable: keep running in memory */ }
  }

  const commit = () => { persist(); notify() }

  const mine = (id: string): PublishJob | undefined => {
    const j = state.jobs[id]
    return j && j.accountId === deps.accountId ? j : undefined
  }

  function transition(id: string, to: JobState, patch: Partial<PublishJob> = {}): boolean {
    const meta = dispatch({ type: 'TRANSITION', id, to, now: deps.now(), patch })
    return !meta.rejected
  }

  function pct(job: PublishJob) {
    return overallProgress({ state: job.state, resumeState: job.resumeState, items: job.items, maxPct: job.maxPct })
  }

  function bumpProgress(id: string) {
    const job = mine(id)
    if (!job) return
    const p = pct(job)
    if (p.pct > job.maxPct) {
      dispatch({ type: 'PATCH', id, patch: { maxPct: p.pct }, now: deps.now() })
      emit({ type: 'progress', job: state.jobs[id], pct: p.pct })
    }
  }

  /* ---------- gating ---------- */

  function gate(job: PublishJob): 'NETWORK' | 'WIFI_ONLY' | null {
    if (!net.online) return 'NETWORK'
    if ((job.wifiOnly ?? deps.wifiOnly?.() ?? false) && !net.wifi) return 'WIFI_ONLY'
    return null
  }

  /* ---------- the pump ---------- */

  async function pump(): Promise<void> {
    if (!started || stopped) return
    if (pumping) { again = true; return }
    pumping = true
    try {
      do {
        again = false
        const now = deps.now()
        for (const id of state.order) {
          if (running.size >= max) break
          const job = mine(id)
          if (!job || job.state !== 'PREPARING' && job.state !== 'COMPRESSING' && job.state !== 'UPLOADING') continue
          if (running.has(id)) continue
          if (job.nextRetryAt && job.nextRetryAt > now) { arm(job); continue }
          const why = gate(job)
          if (why) {
            transition(id, 'PAUSED', { pausedReason: why })
            commit()
            continue
          }
          void run(id)
        }
      } while (again)
    } finally { pumping = false }
    resolveIdle()
  }

  /** Re-pump when a delayed retry becomes due. */
  function arm(job: PublishJob) {
    if (timers.has(job.id) || !job.nextRetryAt) return
    const wait = Math.max(0, job.nextRetryAt - deps.now())
    const schedule = deps.timer ?? ((fn: () => void, ms: number) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) })
    timers.set(job.id, schedule(() => { timers.delete(job.id); void pump() }, wait))
  }

  function resolveIdle() {
    if (running.size > 0 || timers.size > 0) return
    const waiting = state.order.some(id => {
      const j = mine(id)
      return j && (j.state === 'PREPARING' || j.state === 'COMPRESSING' || j.state === 'UPLOADING') && !gate(j)
    })
    if (waiting) return
    while (idleWaiters.length) idleWaiters.shift()!()
  }

  async function run(id: string): Promise<void> {
    const job0 = mine(id)
    if (!job0) return
    const exec = deps.executors[job0.kind]
    const controller = new AbortController()
    running.set(id, controller)
    abortWhy.delete(id)
    if (!exec) {
      running.delete(id)
      transition(id, 'FAILED_FINAL', { failCode: 'NO_EXECUTOR', failMessage: `no executor for ${job0.kind}` })
      commit(); void pump(); return
    }
    const ctx: ExecContext = {
      job: job0,
      signal: controller.signal,
      phase: to => {
        if (controller.signal.aborted) return
        transition(id, to as JobState)
        bumpProgress(id); commit()
      },
      item: (itemId, patch) => {
        if (controller.signal.aborted) return
        dispatch({ type: 'ITEM', id, itemId, patch })
        bumpProgress(id); commit()
      },
      patch: patch => { dispatch({ type: 'PATCH', id, patch, now: deps.now() }); commit() },
      current: () => mine(id),
    }
    try {
      const out = await exec(ctx)
      if (controller.signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
      const patch: Partial<PublishJob> = {
        targetId: out.targetId ?? job0.targetId ?? null, serverJobId: out.serverJobId ?? job0.serverJobId ?? null,
        failCode: null, failMessage: null, nextRetryAt: null, pausedReason: null,
      }
      /* Walk the machine honestly: a job that finished uploading must pass through PROCESSING before PUBLISHED. */
      const cur = () => mine(id)!.state
      if (out.state === 'PUBLISHED' || out.state === 'MODERATION_PENDING') {
        if (cur() !== 'PROCESSING') transition(id, 'PROCESSING')
        transition(id, out.state, patch)
        if (out.state === 'MODERATION_PENDING') bumpProgress(id)
      } else {
        transition(id, 'PROCESSING', patch)
      }
      if (mine(id)?.state === 'PUBLISHED') dispatch({ type: 'PATCH', id, patch: { maxPct: 100 }, now: deps.now() })
    } catch (e) {
      handleFailure(id, classifyJobError(e))
      /* Loop guard: if a refused transition left the job in a working state with nothing scheduled, it would be
         picked up again immediately and spin forever. A job must always move, wait, or stop. */
      const after = mine(id)
      if (after && isRunning(after.state) && abortWhy.get(id) == null
        && !(after.nextRetryAt && after.nextRetryAt > deps.now())) {
        transition(id, 'FAILED_FINAL', { failCode: after.failCode ?? 'ILLEGAL_STATE' })
      }
    } finally {
      running.delete(id)
      abortWhy.delete(id)
      commit()
      void pump()
    }
  }

  function handleFailure(id: string, c: Classified) {
    const job = mine(id)
    if (!job) return
    const why = abortWhy.get(id)
    if (c.kind === 'ABORT') {
      // The reason was set by whoever aborted; the transition is theirs, except a network gate we detected.
      if (why === 'NETWORK') transition(id, 'PAUSED', { pausedReason: 'NETWORK' })
      else if (why === 'WIFI_ONLY') transition(id, 'PAUSED', { pausedReason: 'WIFI_ONLY' })
      else if (why === 'USER_PAUSE') transition(id, 'PAUSED', { pausedReason: 'USER' })
      else if (why === 'CANCEL' || why === 'STOP') { /* handled by the caller */ }
      return
    }
    if (c.kind === 'NETWORK') {
      // Never burns an attempt: the network came back is the retry.
      transition(id, 'PAUSED', { pausedReason: 'NETWORK', failCode: c.code })
      return
    }
    if (c.kind === 'REJECTED') {
      transition(id, 'REJECTED', { rejectionCode: c.code, canAppeal: !!c.canAppeal, failCode: c.code })
      return
    }
    if (c.kind === 'FINAL') {
      transition(id, 'FAILED_FINAL', { failCode: c.code })
      return
    }
    // RETRYABLE: backoff with jitter, bounded attempts, then hand it to the user.
    const attempts = job.attempts + 1
    if (shouldGiveUp(attempts)) {
      transition(id, 'FAILED_RETRYABLE', { failCode: c.code, attempts, nextRetryAt: null })
      return
    }
    // Stay in a working state (re-queued): PREPARING with a delayed start.
    const cur = job.state
    if (cur !== 'PREPARING') {
      /* A phase→PREPARING move is legal only from PAUSED/FAILED_RETRYABLE; re-queue via the pause memory instead. */
      transition(id, 'PAUSED', { pausedReason: null, failCode: c.code, attempts, nextRetryAt: deps.now() + backoffMs(attempts, deps.rand()) })
      transition(id, resumeTarget(mine(id)!) as JobState)
    } else {
      dispatch({ type: 'PATCH', id, patch: { failCode: c.code, attempts, nextRetryAt: deps.now() + backoffMs(attempts, deps.rand()) }, now: deps.now() })
    }
  }

  /* ---------- network ---------- */

  function onNetwork(n: NetworkInfo) {
    net = n
    for (const [id, ctl] of running) {
      const job = mine(id)
      if (!job) continue
      const why = gate(job)
      if (why) { abortWhy.set(id, why); ctl.abort() }
    }
    for (const id of [...state.order]) {
      const job = mine(id)
      if (!job || job.state !== 'PAUSED') continue
      if (job.pausedReason === 'NETWORK' || job.pausedReason === 'WIFI_ONLY' || job.pausedReason === 'RESTART') {
        if (!gate(job)) resumeJob(id)
      }
    }
    void pump()
  }

  function resumeJob(id: string) {
    const job = mine(id)
    if (!job || job.state !== 'PAUSED') return
    transition(id, resumeTarget(job), { pausedReason: null, nextRetryAt: null })
    commit()
  }

  /* ---------- public API ---------- */

  return {
    async start() {
      if (started) return
      started = true; stopped = false
      state = normalizeAfterRestart(deps.load(deps.accountId), deps.now())
      // Only this account's jobs: a foreign job in the blob (should not happen) is dropped.
      for (const id of [...state.order]) if (state.jobs[id]?.accountId !== deps.accountId) dispatch({ type: 'REMOVE', id })
      net = await deps.network.get().catch(() => ({ online: true, wifi: true }))
      unsubNet = deps.network.subscribe(onNetwork)
      persist(); notify()
      for (const id of [...state.order]) {
        const j = mine(id)
        if (j?.state === 'PAUSED' && j.pausedReason === 'RESTART' && !gate(j)) resumeJob(id)
      }
      await pump()
    },
    stop() {
      stopped = true; started = false
      unsubNet?.(); unsubNet = null
      for (const [id, ctl] of running) { abortWhy.set(id, 'STOP'); ctl.abort() }
      for (const cancelTimer of timers.values()) cancelTimer()
      timers.clear()
      persist()
    },
    enqueue(input) {
      if (!(JOB_KINDS as readonly string[]).includes(input.kind)) throw new Error(`unknown kind ${input.kind}`)
      const existing = findByKey(state, deps.accountId, input.idempotencyKey)
      if (existing) { emit({ type: 'enqueued', job: existing, duplicate: true }); return { id: existing.id, duplicate: true } }
      const now = deps.now()
      const items: JobItem[] = input.items.map((it, i) => ({
        bytesConfirmed: 0, state: 'PENDING', ...it, position: i,
      } as JobItem))
      const job: PublishJob = {
        id: deps.uid(), accountId: deps.accountId, kind: input.kind, state: 'DRAFT', idempotencyKey: input.idempotencyKey,
        createdAt: now, updatedAt: now, label: input.label, thumbUri: input.thumbUri ?? null, items, payload: input.payload,
        maxPct: 0, attempts: 0, draftId: input.draftId ?? null, wifiOnly: deps.wifiOnly?.() ?? false,
      }
      dispatch({ type: 'ENQUEUE', job })
      if (input.autoStart !== false) transition(job.id, 'PREPARING')
      commit()
      emit({ type: 'enqueued', job: state.jobs[job.id], duplicate: false })
      void pump()
      return { id: job.id, duplicate: false }
    },
    pause(id) {
      const j = mine(id); if (!j) return
      const ctl = running.get(id)
      if (ctl) { abortWhy.set(id, 'USER_PAUSE'); ctl.abort(); return }
      if (isRunning(j.state)) { transition(id, 'PAUSED', { pausedReason: 'USER' }); commit() }
    },
    resume(id) { resumeJob(id); void pump() },
    cancel(id) {
      const j = mine(id); if (!j) return
      const ctl = running.get(id)
      if (ctl) { abortWhy.set(id, 'CANCEL'); ctl.abort() }
      const cancelTimer = timers.get(id); if (cancelTimer) { cancelTimer(); timers.delete(id) }
      if (!transition(id, 'CANCELLED')) return
      Promise.resolve(deps.onCancel?.(j)).catch(() => {})
      dispatch({ type: 'REMOVE', id })
      commit(); void pump()
    },
    retry(id) {
      const j = mine(id)
      if (!j || j.state !== 'FAILED_RETRYABLE') return
      transition(id, 'PREPARING', { attempts: 0, nextRetryAt: null, failCode: null })
      commit(); void pump()
    },
    dismiss(id) {
      const j = mine(id); if (!j) return
      if (transition(id, 'CANCELLED')) { dispatch({ type: 'REMOVE', id }); commit() }
    },
    reopen(id) {
      const j = mine(id); if (!j) return undefined
      if (!transition(id, 'DRAFT', { failCode: null, rejectionCode: null, nextRetryAt: null, attempts: 0 })) return undefined
      commit()
      return mine(id)
    },
    getState: () => state,
    get: id => mine(id),
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb) } },
    async idle() {
      await pump()
      if (running.size === 0 && timers.size === 0) return
      await new Promise<void>(res => { idleWaiters.push(res) })
    },
  }
}

export { ACTIVE, RETRY }
