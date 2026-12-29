/* =========================================================
   Moderation domain types + the contracts for two gateway keys:

     admin       search-index maintenance (reindex)
     moderation  the STAFF half of automated moderation:
                 review (case queue) · settings (decision engine)
                 · model (training data + classifier registry)
                 · queue (reactive inbox) · blocklist (keyword deny-list)

   Wire truths worth keeping in the types (see services/moderation.js):
   the server runs Jackson `non_null`, so every optional field is an
   ABSENT KEY, never `null` — hence the `?:` below. Rows keep an index
   signature because the DTOs grow fields without notice and the
   consoles read them defensively.
   ========================================================= */

/* ---------- enums (wire spellings) ---------- */

export type ModerationStatus = 'IN_REVIEW' | 'PENDING' | 'APPROVED' | 'REJECTED'
export type ModerationVerdict = 'APPROVE' | 'REVIEW' | 'REJECT'
export type ModerationLabelKey = 'toxic' | 'severe_toxic' | 'obscene' | 'threat' | 'insult' | 'identity_hate'
export type FallbackPolicy = 'FAIL_CLOSED' | 'FAIL_OPEN_SHADOW'
export type ModelVersionStatus = 'TRAINING' | 'EVALUATING' | 'READY' | 'SHADOW' | 'ACTIVE' | 'RETIRED' | 'FAILED'
export type ReasonCode = 'BLOCKLIST' | 'MODEL' | 'SLA_BREACH' | 'DISABLED' | 'NO_TEXT' | 'ADMIN' | 'INFERENCE_UNAVAILABLE'
export type BlocklistSeverity = 'FLAG' | 'BLOCK'
export type DecisionAction = 'APPROVE' | 'REJECT'

/* ---------- review: the automated case queue ---------- */

/** One case in the model-driven review queue. `entityType` is the UPPERCASE enum name. */
export interface ReviewCase {
  caseId: string
  entityType: string
  entityLabel?: string
  entityRef?: string
  parentRef?: string
  authorId?: string
  status: ModerationStatus | string
  reasonCode?: ReasonCode | string
  topLabel?: ModerationLabelKey | string
  topScore?: number
  blocklistHit?: string
  slaBreached?: boolean
  modelVersion?: string
  submittedAt?: string
  holdDeadline?: string
  decidedAt?: string
  /** A hint, never "the body"; the redaction placeholder for private chat. */
  preview?: string
  authorPriorRejections?: number
  [k: string]: any
}

export interface ReviewCounts { inReview: number; pending: number; slaBreached: number }

export interface ReviewListArgs {
  status?: ModerationStatus | string
  entityType?: string
  slaBreached?: boolean
  sort?: 'risk' | 'oldest' | string
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

export interface ReviewList {
  items: ReviewCase[]
  page: number
  pageSize: number
  totalElements: number
  totalPages: number
  /** GLOBAL counts, not those of the filtered result. */
  counts: ReviewCounts
}

export interface CaseField {
  fieldName: string
  text?: string
  verdict?: ModerationVerdict | string
  topLabel?: string
  topScore?: number
  /** `{}` means "could not be read", not "all zero". */
  scores: Record<string, number>
  blocklistHit?: string
  [k: string]: any
}

export interface ThresholdBand { low: number; high: number }

export interface CaseDetail {
  summary: ReviewCase
  fields: CaseField[]
  thresholds: {
    entityType: string
    bands: Record<string, ThresholdBand>
    holdMs?: number
    fallback?: FallbackPolicy | string
    [k: string]: any
  }
  [k: string]: any
}

export interface DecideArgs { action: DecisionAction | string; reason?: string; teachModel?: boolean }
export interface BulkDecideArgs extends DecideArgs { caseIds: string[] }
export interface BulkOutcome { caseId: string; outcome: 'ok' | 'error' | string; error?: string }

/* ---------- settings: decision-engine tuning ---------- */

export interface ModerationSettings {
  /** Raw override rows; values are ALWAYS strings. */
  overrides: Record<string, string>
  /** Flat dotted keys + `entityTypes` keyed by lowercase type key. */
  effective: Record<string, any>
  model?: Record<string, any>
  /** Server copy — render verbatim. */
  warning?: string
  [k: string]: any
}

export interface ThresholdsResult {
  entityType: string
  bands: Record<string, ThresholdBand>
  [k: string]: any
}

export interface PutThresholdsArgs {
  /** Omitted/blank = the GLOBAL band. */
  entityType?: string
  labels: Record<string, { low?: number | null; high?: number | null }>
}

export interface PutHoldDurationsArgs {
  entityType?: string
  holdMs?: number | null
  inlineMs?: number | null
  fallback?: FallbackPolicy | string | null
  enabled?: boolean | null
}

export interface DryRunArgs {
  entityType?: string
  labels?: Record<string, any>
  caseIds?: string[]
}

/* ---------- model: training data + registry ---------- */

export interface TrainingExample {
  id: string
  text: string
  /** Always all six wire labels, 0/1. */
  labels: Record<string, number>
  source: string
  note?: string
  trainedInVersion?: string
  addedAt?: string
  [k: string]: any
}

export interface TrainingExamplesPage {
  items: TrainingExample[]
  page: number
  pageSize: number
  totalElements: number
  summary: Record<string, any> | null
}

export interface LabelledTextArgs {
  text?: string
  word?: string
  labels?: string[] | Record<string, any>
  note?: string
}

/** Raw entity: camelCase label columns, not wire labels. */
export interface GoldenCase {
  id: string
  text: string
  textHash?: string
  toxic?: number
  severeToxic?: number
  obscene?: number
  threat?: number
  insult?: number
  identityHate?: number
  note?: string
  addedBy?: string
  addedAt?: string
  [k: string]: any
}

export interface ModelVersion {
  id: string
  version: string
  status: ModelVersionStatus | string
  jobId?: string
  baseCheckpoint?: string
  trainingExamples: number
  validationCount: number
  macroF1?: number
  gatePassed?: boolean
  gateDetail?: string
  artifactPath?: string
  notes?: string
  error?: string
  trainedAt?: string
  completedAt?: string
  promotedAt?: string
  [k: string]: any
}

export interface ModelVersionsPage {
  items: ModelVersion[]
  totalElements: number
  health: Record<string, any> | null
}

/* ---------- queue: the reactive inbox ---------- */

/** User reports / failed media / keyword hits — a DIFFERENT record from ReviewCase. */
export interface InboxRow { [k: string]: any }

export interface InboxBulkTarget { id: string; type: string }

/* ---------- blocklist ---------- */

export interface BlocklistEntry {
  id: string
  keyword: string
  severity: BlocklistSeverity | string
  note?: string
  createdAt?: string
  [k: string]: any
}

/* ---------- gateways ---------- */

export interface AdminGateway {
  /** The six rebuildable corpora, with what each walk costs. */
  REINDEX_CORPORA: { key: string; label: string; store: string; note: string }[]
  /** Rebuild one corpus. Synchronous — the counts are final. */
  reindex(corpus: string, opts?: { drop?: boolean }): Promise<{
    corpus: string
    indexDropped: boolean
    documentsIndexed: number
    pages: number
    durationMs: number
    note: string
  }>
}

export interface ModerationReviewApi {
  list(args?: ReviewListArgs): Promise<ReviewList>
  get(caseId: string): Promise<CaseDetail>
  /** Single decisions need no step-up. */
  decide(caseId: string, args: DecideArgs): Promise<ReviewCase>
  /** STEP-UP REQUIRED (1..100 ids). Per-item failures come back as rows. */
  bulk(args: BulkDecideArgs): Promise<BulkOutcome[]>
  /** `status` may be the synthetic `GONE` when the case row no longer exists. */
  rescore(caseId: string): Promise<{ caseId: string; status: string }>
  metrics(args?: { windowHours?: number }): Promise<any>
}

export interface ModerationSettingsApi {
  get(): Promise<ModerationSettings>
  thresholds(entityType?: string): Promise<ThresholdsResult>
  /** STEP-UP REQUIRED. */
  putThresholds(args: PutThresholdsArgs): Promise<any>
  /** STEP-UP REQUIRED. */
  putHoldDurations(args: PutHoldDurationsArgs): Promise<any>
  dryRun(args?: DryRunArgs): Promise<any>
  /** STEP-UP REQUIRED. */
  rawPut(key: string, value: unknown): Promise<any>
  /** STEP-UP REQUIRED. */
  rawDelete(key: string): Promise<any>
  /** STEP-UP REQUIRED. */
  reset(): Promise<any>
}

export interface ModerationModelApi {
  trainingExamples(args?: { source?: string; page?: number; pageSize?: number; signal?: AbortSignal }): Promise<TrainingExamplesPage>
  addTrainingExample(args: LabelledTextArgs): Promise<TrainingExample>
  addWord(args: LabelledTextArgs): Promise<any>
  removeTrainingExample(id: string): Promise<any>
  goldenCases(args?: { page?: number; pageSize?: number }): Promise<GoldenCase[]>
  addGoldenCase(args: LabelledTextArgs): Promise<GoldenCase>
  removeGoldenCase(id: string): Promise<any>
  versions(args?: { page?: number; pageSize?: number; signal?: AbortSignal }): Promise<ModelVersionsPage>
  /** STEP-UP REQUIRED. */
  retrain(args?: { baseVersion?: string; notes?: string }): Promise<any>
  retrainRefresh(): Promise<any>
  /** STEP-UP REQUIRED. */
  promote(id: string, opts?: { force?: boolean }): Promise<any>
  shadow(id: string): Promise<any>
  /** STEP-UP REQUIRED. */
  rollback(): Promise<any>
  scoreProbe(text: string): Promise<any>
}

export interface ModerationQueueApi {
  list(args?: { source?: string; targetType?: string; page?: number; pageSize?: number; signal?: AbortSignal }): Promise<InboxRow[]>
  resolveKeyword(hitId: string): Promise<any>
  /** STEP-UP REQUIRED (1..100 targets). */
  bulk(args: { action: string; targets: InboxBulkTarget[]; reason?: string }): Promise<any>
}

export interface ModerationBlocklistApi {
  list(): Promise<BlocklistEntry[]>
  /** STEP-UP REQUIRED. */
  add(args: { keyword: string; severity?: BlocklistSeverity | string; note?: string }): Promise<BlocklistEntry>
  update(id: string, args: { severity?: BlocklistSeverity | string; note?: string }): Promise<BlocklistEntry>
  remove(id: string): Promise<any>
  test(text: string): Promise<any>
}

export interface ModerationGateway {
  review: ModerationReviewApi
  settings: ModerationSettingsApi
  model: ModerationModelApi
  queue: ModerationQueueApi
  blocklist: ModerationBlocklistApi
}

declare module '@/shared/api/registry' {
  interface Gateways {
    admin: AdminGateway
    moderation: ModerationGateway
  }
}
