/* =========================================================
   Publish queue reducer — pure.

   The queue is a plain object so it can be persisted as JSON
   and replayed after a kill. Every change goes through
   `reduce`, which enforces the state machine and idempotency.
   ========================================================= */
import { ACTIVE, NEEDS_USER, RUNNING, applyTransition } from './jobMachine.ts'
import type { JobState } from './jobMachine.ts'
import type { JobItem, PublishJob, QueueState } from './jobTypes.ts'

export const emptyQueue = (): QueueState => ({ jobs: {}, order: [] })

export type QueueAction =
  | { type: 'ENQUEUE'; job: PublishJob }
  | { type: 'TRANSITION'; id: string; to: JobState; now: number; patch?: Partial<PublishJob> }
  | { type: 'PATCH'; id: string; patch: Partial<PublishJob>; now: number }
  | { type: 'ITEM'; id: string; itemId: string; patch: Partial<JobItem> }
  | { type: 'REMOVE'; id: string }
  | { type: 'HYDRATE'; state: QueueState; now: number }

export interface ReduceMeta {
  /** ENQUEUE resolved to an existing job (duplicate tap / retry of the same flow). */
  duplicateOf?: string
  /** TRANSITION was refused — why. */
  rejected?: string
}

/** (accountId, idempotencyKey) → existing job id. */
export function findByKey(state: QueueState, accountId: string, key: string): PublishJob | undefined {
  for (const id of state.order) {
    const j = state.jobs[id]
    if (j && j.accountId === accountId && j.idempotencyKey === key) return j
  }
  return undefined
}

export function reduce(state: QueueState, action: QueueAction, meta?: ReduceMeta): QueueState {
  switch (action.type) {
    case 'ENQUEUE': {
      const dup = findByKey(state, action.job.accountId, action.job.idempotencyKey)
      if (dup) { if (meta) meta.duplicateOf = dup.id; return state }
      return { jobs: { ...state.jobs, [action.job.id]: action.job }, order: [...state.order, action.job.id] }
    }
    case 'TRANSITION': {
      const job = state.jobs[action.id]
      if (!job) return state
      const r = applyTransition(job, action.to, action.now, action.patch ?? {})
      if (!r.ok) { if (meta) meta.rejected = r.reason; return state }
      if (r.job === job) return state
      return { ...state, jobs: { ...state.jobs, [job.id]: r.job } }
    }
    case 'PATCH': {
      const job = state.jobs[action.id]
      if (!job) return state
      /* `maxPct` is a ratchet: a patch can raise it, never lower it. */
      const patch = { ...action.patch }
      if (patch.maxPct != null) patch.maxPct = Math.max(job.maxPct, patch.maxPct)
      return { ...state, jobs: { ...state.jobs, [job.id]: { ...job, ...patch, updatedAt: action.now } } }
    }
    case 'ITEM': {
      const job = state.jobs[action.id]
      if (!job) return state
      const items = job.items.map(i => (i.id === action.itemId ? { ...i, ...action.patch } : i))
      return { ...state, jobs: { ...state.jobs, [job.id]: { ...job, items } } }
    }
    case 'REMOVE': {
      if (!state.jobs[action.id]) return state
      const rest = { ...state.jobs }
      delete rest[action.id]
      return { jobs: rest, order: state.order.filter(i => i !== action.id) }
    }
    case 'HYDRATE': return normalizeAfterRestart(action.state, action.now)
    default: return state
  }
}

/** After an app kill nothing is running any more. Working jobs become PAUSED(RESTART) at the phase they were in. */
export function normalizeAfterRestart(state: QueueState, now: number): QueueState {
  const jobs: Record<string, PublishJob> = {}
  const order: string[] = []
  for (const id of state.order) {
    const j = state.jobs[id]
    if (!j) continue
    if (j.state === 'CANCELLED') continue
    if (j.state === 'PUBLISHED' && now - j.updatedAt > 24 * 3600 * 1000) continue   // a day of "published" history is plenty
    let next = j
    if ((RUNNING as readonly string[]).includes(j.state)) {
      next = { ...j, state: 'PAUSED', resumeState: j.state, pausedReason: 'RESTART', updatedAt: now }
    }
    jobs[id] = next
    order.push(id)
  }
  return { jobs, order }
}

/* ---------- selectors ---------- */

export const jobsFor = (state: QueueState, accountId: string): PublishJob[] =>
  state.order.map(id => state.jobs[id]).filter((j): j is PublishJob => !!j && j.accountId === accountId)

export interface TrackerView { shown: PublishJob[]; extra: number }

/** The feed tracker: needs-attention first, then still-going, newest first; at most `max`, then "+N more".
 *  Chat attachments are mirrored on /create/uploads but kept OFF this card — the chat bubble already shows them. */
export function trackerJobs(state: QueueState, accountId: string, max = 3, now: number = Date.now()): TrackerView {
  const list = jobsFor(state, accountId).filter(j => j.kind !== 'CHAT_ATTACHMENT').filter(j =>
    (ACTIVE as readonly string[]).includes(j.state) || (NEEDS_USER as readonly string[]).includes(j.state)
    || (j.state === 'PUBLISHED' && now - j.updatedAt < 8000))
  const rank = (j: PublishJob) => ((NEEDS_USER as readonly string[]).includes(j.state) ? 0 : 1)
  list.sort((a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt)
  return { shown: list.slice(0, max), extra: Math.max(0, list.length - max) }
}

/** Anything unfinished that would upload under this account — used by the sign-out guard. */
export function pendingForAccount(state: QueueState, accountId: string): PublishJob[] {
  return jobsFor(state, accountId).filter(j => (ACTIVE as readonly string[]).includes(j.state) && j.state !== 'PROCESSING' && j.state !== 'MODERATION_PENDING')
}

/* ---------- persistence ---------- */

export const QUEUE_VERSION = 1
export const queueKey = (accountId: string) => `nibras_publish_queue_v${QUEUE_VERSION}:${accountId}`

export function serializeQueue(state: QueueState, accountId: string): string {
  const jobs = jobsFor(state, accountId)
  return JSON.stringify({ v: QUEUE_VERSION, jobs })
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** Tolerant: bad JSON or malformed jobs are dropped, never thrown. */
export function deserializeQueue(raw: string | null | undefined, accountId: string): QueueState {
  if (!raw) return emptyQueue()
  let data: unknown
  try { data = JSON.parse(raw) } catch { return emptyQueue() }
  if (!isObj(data) || data.v !== QUEUE_VERSION || !Array.isArray(data.jobs)) return emptyQueue()
  const jobs: Record<string, PublishJob> = {}
  const order: string[] = []
  for (const j of data.jobs as unknown[]) {
    if (!isObj(j) || typeof j.id !== 'string' || typeof j.state !== 'string' || typeof j.kind !== 'string') continue
    if (j.accountId !== accountId) continue          // never replay another account's job
    if (typeof j.idempotencyKey !== 'string' || !Array.isArray(j.items)) continue
    const job = {
      attempts: 0, maxPct: 0, payload: {}, label: '', createdAt: 0, updatedAt: 0, ...j,
    } as unknown as PublishJob
    jobs[job.id] = job
    order.push(job.id)
  }
  return { jobs, order }
}

/* ---------- same-file reuse ---------- */

/** Key under which an uploaded blob can be reused: identical bytes by hash + size. */
export const contentKey = (item: Pick<JobItem, 'contentHash' | 'bytesTotal'>): string | null =>
  item.contentHash ? `${item.contentHash}:${item.bytesTotal}` : null

export interface UploadedRef { mediaId: string; uploadedAt: number }

/** Which of these items already have an uploaded copy (by content hash)? Items without a hash never match. */
export function reusableUploads(items: JobItem[], index: Record<string, UploadedRef>): Record<string, UploadedRef> {
  const out: Record<string, UploadedRef> = {}
  for (const it of items) {
    const k = contentKey(it)
    if (k && index[k]) out[it.id] = index[k]
  }
  return out
}
