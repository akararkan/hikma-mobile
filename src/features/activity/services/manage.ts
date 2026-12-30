/* =========================================================
   Your activity, manage page: the client for the manage endpoints.
   Contract: nibras-backend/docs/activity-manage/PHASE0_REPORT.md §6.1.

   Everything is under the signed-in person: no user id is ever sent
   (the server reads it from the token and ignores one). The parsing
   lives in lib/manageWire.ts (tested); this file only talks HTTP.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { assetUrl } from '@/shared/api/config.js'
import type { ManageQuery } from '../lib/manageFilters'
import {
  idsBody, likeItemsBody, parseBulkResult, parseManagePage, parseSummary,
  type BulkResult, type LikeRef, type ManagePage, type ManageSummary, type ManageTab,
} from '../lib/manageWire'

const BASE = '/api/v1/users/me/activity/manage'

export interface ManageListQuery extends Partial<ManageQuery> {
  cursor?: string | null
  limit?: number
  signal?: AbortSignal
}

export const activityManage = {
  async summary(signal?: AbortSignal): Promise<ManageSummary> {
    return parseSummary(await http.get(`${BASE}/summary`, undefined, { signal }))
  },

  async list(tab: ManageTab, q: ManageListQuery = {}): Promise<ManagePage> {
    const raw = await http.get(`${BASE}/${tab}`, {
      cursor: q.cursor || undefined,
      limit: q.limit ?? 30,
      type: q.type || undefined,
      sort: q.sort && q.sort !== 'desc' ? q.sort : undefined,
      from: q.from || undefined,
      to: q.to || undefined,
    }, { signal: q.signal })
    return parseManagePage(raw, tab, assetUrl)
  },

  /** Posts, reels and stories (1 to 100 ids). Soft delete for posts and reels; stories are final. */
  async deletePosts(ids: readonly string[]): Promise<BulkResult> {
    return parseBulkResult(await http.post(`${BASE}/posts/delete`, idsBody(ids)))
  },
  /** Undo of a post delete: the ids `restorableIds` named. Gone for good (purged) = skipped. */
  async restorePosts(ids: readonly string[]): Promise<BulkResult> {
    return parseBulkResult(await http.post(`${BASE}/posts/restore`, idsBody(ids)))
  },
  /** Comments and replies (1 to 100 ids); an unavailable row's id is allowed ("Remove"). */
  async deleteComments(ids: readonly string[]): Promise<BulkResult> {
    return parseBulkResult(await http.post(`${BASE}/comments/delete`, idsBody(ids)))
  },
  /** Likes (1 to 100), unavailable ones included. `likedAt` is the row's own time. */
  async removeLikes(items: readonly LikeRef[]): Promise<BulkResult> {
    return parseBulkResult(await http.post(`${BASE}/likes/remove`, likeItemsBody(items)))
  },
  /** Puts likes back with their ORIGINAL time (no notification). The page itself uses the deferred commit, so nothing
   *  was sent yet when Undo is tapped; this is for a like that was already sent. */
  async restoreLikes(items: readonly LikeRef[]): Promise<BulkResult> {
    return parseBulkResult(await http.post(`${BASE}/likes/restore`, likeItemsBody(items)))
  },
}
