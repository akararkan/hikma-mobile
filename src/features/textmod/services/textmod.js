/* =========================================================
   Text moderation v2, the HTTP driver (docs/moderation/DESIGN.md 2 and 5).

     POST /api/v1/moderation/text/check          advisory, before Post / Reply / Save
     GET  /api/v1/moderation/my-decisions        the last 30 days, no text
     POST /api/v1/moderation/appeals             one per decision, note up to 500
     GET  /api/v1/moderation/appeals/{id}        open | upheld | overturned

   The check is ADVISORY. It is called with a 700 ms budget, never toasts a 429 ("Slow down" would be wrong for a
   call the person did not make), and every status below is an expected outcome, not a failure to log. The caller
   fails open on anything. No text is ever logged: errors carry the route template, never the body.
   ========================================================= */
import { http } from '@/shared/api/http.js'

const BASE = '/api/v1/moderation'
/** Statuses that are normal outcomes of an advisory call (an older server has no route: 404; a throttle: 429). */
const QUIET_CHECK = [400, 401, 403, 404, 405, 422, 429, 500, 502, 503, 504]

const STATUSES = new Set(['open', 'upheld', 'overturned'])
const statusOf = (v) => {
  const s = typeof v === 'string' ? v.toLowerCase() : ''
  return STATUSES.has(s) ? s : null
}

export function decisionFrom(dto) {
  const decisionId = String(dto?.decisionId ?? dto?.id ?? '')
  return {
    id: decisionId,
    decisionId,
    surface: String(dto?.surface || ''),
    action: String(dto?.action || '').toLowerCase(),
    createdAt: dto?.createdAt || null,
    appealable: dto?.appealable === true,
    appealStatus: statusOf(dto?.appealStatus),
    appealId: dto?.appealId == null || dto.appealId === '' ? null : String(dto.appealId),
  }
}

export const textmod = {
  check(body, opts = {}) {
    return http.post(`${BASE}/text/check`, body, {
      signal: opts.signal,
      deadlineMs: opts.deadlineMs ?? 700,
      quiet429: true,
      quiet: QUIET_CHECK,
    })
  },
  async myDecisions({ limit = 30, cursor, signal } = {}) {
    const r = await http.get(`${BASE}/my-decisions`, { limit, cursor }, { signal })
    const rows = Array.isArray(r?.items) ? r.items : Array.isArray(r) ? r : []
    return {
      items: rows.map(decisionFrom).filter(d => d.decisionId),
      nextCursor: typeof r?.nextCursor === 'string' && r.nextCursor ? r.nextCursor : null,
    }
  },
  async appeal({ decisionId, note }) {
    const body = { decisionId: String(decisionId) }
    const trimmed = typeof note === 'string' ? note.trim().slice(0, 500) : ''
    if (trimmed) body.note = trimmed
    const r = await http.post(`${BASE}/appeals`, body)
    return { appealId: String(r?.appealId ?? ''), status: statusOf(r?.status) || 'open' }
  },
  async appealStatus(appealId, { signal } = {}) {
    const r = await http.get(`${BASE}/appeals/${encodeURIComponent(String(appealId))}`, undefined, { signal })
    const status = statusOf(r?.status) || 'open'
    const key = r?.answerKey
    return {
      appealId: String(r?.appealId ?? appealId),
      status,
      answerKey: key === 'mod.appealOverturned' || key === 'mod.appealUpheld' ? key : null,
    }
  },
}
