/* =========================================================
   In-memory text-moderation adapter (previews and tests, mock mode only).

   The check answers `nudge` for text that starts with the dev marker "[[nudge]]", `block`-like decisions are not
   simulated (the write mocks decide those). Decisions and appeals are a tiny in-memory list. No network.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import type { AppealAnswer, DecisionRow, TextmodGateway } from '../types'

const MARKER = '[[nudge]]'

export function createTextmodMock(): TextmodGateway {
  const decisions: DecisionRow[] = [
    { id: 'd-1', decisionId: 'd-1', surface: 'comment', action: 'limit', createdAt: '2026-12-28T10:00:00.000Z', appealable: true, appealStatus: null, appealId: null },
    { id: 'd-2', decisionId: 'd-2', surface: 'caption', action: 'hold', createdAt: '2026-12-27T09:00:00.000Z', appealable: true, appealStatus: 'open', appealId: 'a-2' },
    { id: 'd-3', decisionId: 'd-3', surface: 'display_name', action: 'block', createdAt: '2026-12-20T09:00:00.000Z', appealable: false, appealStatus: null, appealId: null },
  ]
  const appeals = new Map<string, AppealAnswer>([['a-2', { appealId: 'a-2', status: 'open', answerKey: null }]])
  return {
    async check(body) {
      const nudge = typeof body.text === 'string' && body.text.startsWith(MARKER)
      return { decisionId: null, action: nudge ? 'nudge' : 'allow', messageKey: null, supportCard: false, appealable: false }
    },
    async myDecisions() { return { items: decisions.map(d => ({ ...d })), nextCursor: null } },
    async appeal({ decisionId }) {
      const row = decisions.find(d => d.decisionId === decisionId)
      if (!row || !row.appealable) throw new ApiError(404, 'NOT_FOUND', 'Not found', null)
      if (row.appealStatus) throw new ApiError(409, 'APPEAL_EXISTS', 'Conflict', null)
      const appealId = `a-${decisionId}`
      row.appealStatus = 'open'
      row.appealId = appealId
      appeals.set(appealId, { appealId, status: 'open', answerKey: null })
      return { appealId, status: 'open' }
    },
    async appealStatus(appealId) {
      const a = appeals.get(appealId)
      if (!a) throw new ApiError(404, 'NOT_FOUND', 'Not found', null)
      return { ...a }
    },
  }
}

export function createMockGateways(): Pick<Gateways, 'textmod'> {
  return { textmod: createTextmodMock() }
}
