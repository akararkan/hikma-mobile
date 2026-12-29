/* Shapes shared by the pure queue modules and the runtime. Type-only. */
import type { JobKind, JobState } from './jobMachine.ts'

export type ItemMediaKind = 'IMAGE' | 'VIDEO' | 'FILE' | 'AUDIO'
export type ItemState = 'PENDING' | 'COMPRESSING' | 'UPLOADING' | 'DONE' | 'FAILED'
export type PauseReason = 'NETWORK' | 'WIFI_ONLY' | 'USER' | 'RESTART'

export interface JobItem {
  id: string
  position: number
  mediaKind: ItemMediaKind
  uri: string
  name?: string
  mime?: string
  bytesTotal: number
  bytesConfirmed: number
  state: ItemState
  compressFraction?: number
  compressDone?: boolean
  /** sha-256 hex of the picked file, when computed — lets a duplicate upload be reused. */
  contentHash?: string
  uploadId?: string
  mediaId?: string
}

export interface PublishJob {
  id: string
  accountId: string
  kind: JobKind
  state: JobState
  resumeState?: JobState | null
  /** One key per create flow — a second Share tap resolves to the same job. */
  idempotencyKey: string
  createdAt: number
  updatedAt: number
  /** Short human label for the tracker ("Post · 3 photos"). */
  label: string
  thumbUri?: string | null
  items: JobItem[]
  /** Opaque, JSON-safe data the executor for this `kind` needs (caption, audience, layout…). */
  payload: Record<string, unknown>
  /** Highest percent ever shown (monotonic floor). */
  maxPct: number
  serverJobId?: string | null
  /** The created post / reel / story id once published. */
  targetId?: string | null
  failCode?: string | null
  failMessage?: string | null
  attempts: number
  nextRetryAt?: number | null
  pausedReason?: PauseReason | null
  rejectionCode?: string | null
  canAppeal?: boolean
  wifiOnly?: boolean
  draftId?: string | null
}

export interface QueueState {
  jobs: Record<string, PublishJob>
  order: string[]
}
