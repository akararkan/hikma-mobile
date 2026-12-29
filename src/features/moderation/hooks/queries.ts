/* =========================================================
   Moderation server-state hooks (staff console).

   Reads go through the gateway registry (`api.moderation`).
   The queue is offset-paged (`page`/`pageSize`, no cursors), so
   the infinite hook turns a page index into the cursor string.
   Counts in the response are GLOBAL, not per filter.

   Writes: a single decision is OPTIMISTIC (the row leaves the
   in-review list at once, snapshot + rollback + reconcile);
   bulk decisions are not — the server answers per item and the
   result must be read. Guarded writes take a `StepUpRunner` so
   the one dialog covers the run. Mutations keep the default
   `networkMode: 'online'`: offline decisions are held and replay.
   ========================================================= */
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import {
  decideCase, decideMany, loadReviewQueue, noStepUp,
  type BulkDecisionResult, type DecisionOptions, type DecisionResult, type StepUpRunner,
} from '../services/useCases'
import type {
  BlocklistEntry, CaseDetail, DecisionAction, ModerationSettings, ModelVersionsPage, ReviewCase,
} from '../types'

export const moderationKeys = {
  all: ['moderation'] as const,
  queue: () => ['moderation', 'queue'] as const,
  queueFiltered: (f: { status?: string; entityType?: string; slaBreached?: boolean; sort?: string }) =>
    ['moderation', 'queue', f.status ?? '', f.entityType ?? '', !!f.slaBreached, f.sort ?? ''] as const,
  caseDetail: (id: string) => ['moderation', 'case', id] as const,
  metrics: (windowHours: number) => ['moderation', 'metrics', windowHours] as const,
  settings: () => ['moderation', 'settings'] as const,
  thresholds: (entityType: string) => ['moderation', 'thresholds', entityType] as const,
  versions: () => ['moderation', 'model', 'versions'] as const,
  blocklist: () => ['moderation', 'blocklist'] as const,
}

const PAGE = 50

export function useReviewQueue(filters: { status?: string; entityType?: string; slaBreached?: boolean; sort?: string } = {}, enabled = true) {
  return useApiInfinite<ReviewCase>(
    moderationKeys.queueFiltered(filters),
    async (cursor, signal) => {
      const page = cursor ? Number(cursor) : 0
      const res = await loadReviewQueue(api.moderation, { ...filters, page, pageSize: PAGE, signal })
      return { items: res.items, nextCursor: page + 1 < res.totalPages ? String(page + 1) : null }
    },
    { enabled },
  )
}

export function useReviewCase(caseId: string | undefined) {
  return useApiQuery<CaseDetail>(moderationKeys.caseDetail(caseId ?? ''), () => api.moderation.review.get(caseId as string), { enabled: !!caseId })
}

export function useModerationMetrics(windowHours = 24) {
  return useApiQuery<any>(moderationKeys.metrics(windowHours), () => api.moderation.review.metrics({ windowHours }), { staleTime: 60_000 })
}

export function useModerationSettings() {
  return useApiQuery<ModerationSettings>(moderationKeys.settings(), () => api.moderation.settings.get())
}

export function useModelVersions() {
  return useApiQuery<ModelVersionsPage>(moderationKeys.versions(), signal => api.moderation.model.versions({ signal }))
}

export function useBlocklist() {
  return useApiQuery<BlocklistEntry[]>(moderationKeys.blocklist(), () => api.moderation.blocklist.list())
}

/* ---------------------------------------------------------
   Optimistic single decision: drop the row from every cached
   queue page, roll back on failure, reconcile on settle.
   --------------------------------------------------------- */

interface DecideVars { review: Pick<ReviewCase, 'caseId' | 'entityType'>; action: DecisionAction; options?: DecisionOptions }
type QueueSnap = [readonly unknown[], InfiniteData<{ items: ReviewCase[]; nextCursor?: string | null }> | undefined][]

export function useDecideCase() {
  const qc = useQueryClient()
  return useApiMutation<DecideVars, DecisionResult>(
    ({ review, action, options }) => decideCase(api.moderation, review, action, options),
    {
      onMutate: async ({ review }): Promise<QueueSnap> => {
        await qc.cancelQueries({ queryKey: moderationKeys.queue() })
        const snaps = qc.getQueriesData<InfiniteData<{ items: ReviewCase[]; nextCursor?: string | null }>>({ queryKey: moderationKeys.queue() })
        qc.setQueriesData<InfiniteData<{ items: ReviewCase[]; nextCursor?: string | null }>>({ queryKey: moderationKeys.queue() }, data =>
          data && { ...data, pages: data.pages.map(p => ({ ...p, items: p.items.filter(r => r.caseId !== review.caseId) })) })
        return snaps as QueueSnap
      },
      onError: (_e, _v, ctx) => {
        for (const [key, data] of (ctx as QueueSnap | undefined) ?? []) qc.setQueryData(key, data)
      },
      onSettled: (_d, _e, { review }) => {
        void qc.invalidateQueries({ queryKey: moderationKeys.queue() })
        void qc.invalidateQueries({ queryKey: moderationKeys.caseDetail(review.caseId) })
        void qc.invalidateQueries({ queryKey: ['moderation', 'metrics'] })
      },
    },
  )
}

/** Bulk decision — step-up guarded, chunked, per-item results. Not optimistic. */
export function useDecideMany(stepUp: StepUpRunner = noStepUp) {
  return useApiMutation<{ caseIds: string[]; action: DecisionAction; options?: DecisionOptions }, BulkDecisionResult>(
    ({ caseIds, action, options }) => decideMany(api.moderation, caseIds, action, options, stepUp),
    { invalidate: [moderationKeys.queue(), ['moderation', 'metrics']] },
  )
}

