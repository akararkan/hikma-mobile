/* =========================================================
   Publish-jobs HTTP client — backend docs/create/CREATE_FLOW.md.

   The server half is OPTIONAL from the client's point of view:
   `available()` probes once and caches, and every caller falls
   back to the local queue + the existing create endpoints when
   the endpoints are absent (older server, feature flag off).
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { isUuid } from '@/shared/api/uuid.js'

const JOBS = '/api/v1/publish-jobs'

let probed: { ok: boolean; at: number } | null = null
const REPROBE_MS = 5 * 60 * 1000

/** Are server-side publish jobs on? 404/405/501/503 mean "not here" — cached for five minutes. */
export async function available(): Promise<boolean> {
  const now = Date.now()
  if (probed && now - probed.at < REPROBE_MS) return probed.ok
  try {
    await http.get(JOBS, { limit: 1 })
    probed = { ok: true, at: now }
  } catch (e: any) {
    const s = e?.status
    /* Network trouble says nothing about the server: don't cache a "no" from it. */
    if (s == null) return probed?.ok ?? false
    probed = { ok: !(s === 404 || s === 405 || s === 501 || s === 503), at: now }
  }
  return probed.ok
}
export const forgetProbe = () => { probed = null }

export interface ServerJob {
  id: string
  kind: string
  state: string
  progressPct?: number
  progressType?: string
  failCode?: string | null
  failHint?: string | null
  retryable?: boolean
  reasonCode?: string | null
  targetId?: string | null
  items?: { position: number; state: string; bytesTotal?: number; bytesConfirmed?: number; mediaId?: string | null }[]
  allowedActions?: string[]
}

export const publishJobsApi = {
  create: (body: unknown, idempotencyKey: string, signal?: AbortSignal): Promise<ServerJob> =>
    http.post(JOBS, body, { headers: { 'Idempotency-Key': idempotencyKey }, signal }),
  get: (id: string, signal?: AbortSignal): Promise<ServerJob> => http.get(`${JOBS}/${id}`, undefined, { signal }),
  attach: (id: string, position: number, body: unknown, signal?: AbortSignal): Promise<ServerJob> =>
    http.put(`${JOBS}/${id}/items/${position}`, body, { signal }),
  phase: (id: string, body: unknown): Promise<ServerJob> => http.post(`${JOBS}/${id}/phase`, body),
  pause: (id: string, reason: 'USER' | 'WAITING_FOR_NETWORK' | 'WIFI_ONLY'): Promise<ServerJob> => http.post(`${JOBS}/${id}/pause`, { reason }),
  resume: (id: string): Promise<ServerJob> => http.post(`${JOBS}/${id}/resume`),
  cancel: (id: string): Promise<ServerJob> => http.post(`${JOBS}/${id}/cancel`),
  retry: (id: string): Promise<ServerJob> => http.post(`${JOBS}/${id}/retry`),
  list: (query?: Record<string, unknown>): Promise<{ items: ServerJob[]; nextCursor?: string | null }> => http.get(JOBS, query),

  /** Cross-device drafts (opaque JSON owned by the client, ≤ 64 KiB). */
  putDraft: (id: string, body: { kind: string; data: unknown }) => (isUuid(id) ? http.put(`/api/v1/drafts/${id}`, body) : Promise.resolve(null)),
  listDrafts: (query?: Record<string, unknown>): Promise<{ items?: { id: string; kind: string; data: unknown; updatedAt: string }[] } | { id: string; kind: string; data: unknown; updatedAt: string }[]> =>
    http.get('/api/v1/drafts', query),
  deleteDraft: (id: string) => (isUuid(id) ? http.del(`/api/v1/drafts/${id}`) : Promise.resolve(null)),

  /** Create-flow preferences (Wi-Fi only, background upload). */
  getPrefs: (): Promise<{ uploadOnWifiOnly?: boolean; backgroundUpload?: boolean }> => http.get('/api/v1/settings/create'),
  putPrefs: (body: { uploadOnWifiOnly?: boolean; backgroundUpload?: boolean }) => http.put('/api/v1/settings/create', body),

  analytics: (events: { name: string; props?: Record<string, unknown>; ts: string }[]) => http.post('/api/v1/create/analytics', { events }),
}
