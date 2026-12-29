/* =========================================================
   In-memory topics adapter (previews + tests).

   The tags gateway over seeded, deterministic data: trending
   leaderboard, per-tag content feed, usage, prefix autocomplete —
   usage counts move when content is "published" via the exposed
   `bump`. No network, no React, no src/mocks.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import type { HashtagPostRow, TagContentRow, TagsGateway } from '../types'

const BASE = Date.parse('2026-06-01T12:00:00.000Z')
const iso = (offsetMin: number) => new Date(BASE + offsetMin * 60_000).toISOString()
const delay = <T>(v: T): Promise<T> => Promise.resolve(v)

/* ---------- tags ---------- */

type Scope = 'QUESTION' | 'RESEARCH' | 'POST' | 'REEL'
const SCOPES: Scope[] = ['QUESTION', 'RESEARCH', 'POST', 'REEL']

const normalizeTag = (t: unknown) => String(t || '').trim().replace(/^#+/, '').toLowerCase().slice(0, 100)

const SEED_USAGE: Record<string, Record<Scope, number>> = {
  usul: { QUESTION: 118, RESEARCH: 96, POST: 174, REEL: 24 },
  hadith: { QUESTION: 92, RESEARCH: 61, POST: 120, REEL: 18 },
  maqasid: { QUESTION: 40, RESEARCH: 73, POST: 55, REEL: 6 },
  manuscripts: { QUESTION: 22, RESEARCH: 48, POST: 81, REEL: 31 },
  fatwa: { QUESTION: 64, RESEARCH: 30, POST: 42, REEL: 3 },
  isnad: { QUESTION: 18, RESEARCH: 35, POST: 27, REEL: 2 },
  tafsir: { QUESTION: 77, RESEARCH: 52, POST: 98, REEL: 14 },
}

function createTags(): TagsGateway {
  const usage = new Map<string, Record<Scope, number>>(Object.entries(SEED_USAGE).map(([k, v]) => [k, { ...v }]))
  const totalOf = (u: Record<Scope, number>, scope: string) =>
    scope === 'ALL' ? SCOPES.reduce((n, s) => n + u[s], 0) : (u[scope as Scope] ?? 0)

  const guardTag = (tag: string) => {
    const t = normalizeTag(tag)
    if (!t) throw new ApiError(400, 'INVALID_TAG', 'A tag cannot be empty.', null)
    return t
  }
  const rowsFor = (tag: string): TagContentRow[] => {
    const u = usage.get(tag)
    if (!u) return []
    const types: [Scope, string][] = [['QUESTION', 'QUESTION'], ['RESEARCH', 'RESEARCH'], ['POST', 'POST'], ['REEL', 'REEL']]
    const rows: TagContentRow[] = []
    let i = 0
    for (const [scope, type] of types) {
      const n = Math.min(4, u[scope])
      for (let k = 0; k < n; k++, i++) {
        const createdAt = iso(-(i * 37 + 5))
        rows.push({
          id: `${scope.toLowerCase()}-${tag}-${k}`, type, contentType: type, contentId: `${scope.toLowerCase()}-${tag}-${k}`,
          authorId: ['u-amina', 'u-yusuf', 'u-karwan'][i % 3], titlePreview: `${tag} — ${type.toLowerCase()} ${k + 1}`, createdAt, time: `${i * 37 + 5}m`,
        })
      }
    }
    return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }

  return {
    async trending({ scope = 'ALL', limit = 20 } = {}) {
      const lim = Math.max(1, Math.min(100, Number(limit) || 20))
      const ranked = [...usage].map(([tag, u]) => ({ tag, usageCount: totalOf(u, scope) }))
        .filter(r => r.usageCount > 0)
        .sort((a, b) => b.usageCount - a.usageCount || a.tag.localeCompare(b.tag))
        .slice(0, lim)
      return delay(ranked.map((r, i) => ({ ...r, rank: i + 1 })))
    },
    async content(tag, { cursor, pageSize = 20 } = {}) {
      const t = guardTag(tag)
      const rows = rowsFor(t)
      const start = cursor ? Number(cursor) : 0
      if (!Number.isInteger(start) || start < 0) throw new ApiError(400, 'INVALID_CURSOR', 'That page marker is not valid.', null)
      const items = rows.slice(start, start + pageSize)
      const end = start + items.length
      return delay({ tag: t, items, nextCursor: end < rows.length ? String(end) : '', pageSize })
    },
    async usage(tag, { scope = 'ALL' } = {}) {
      const t = guardTag(tag)
      const u = usage.get(t)
      if (scope === '*') return delay({ tag: t, scopes: { ALL: u ? totalOf(u, 'ALL') : 0, ...(u || {}) } })
      return delay({ tag: t, scope, usageCount: u ? totalOf(u, scope) : 0 })
    },
    async hashtagPosts(tag, { cursor, pageSize = 20 } = {}) {
      const t = guardTag(tag)
      const rows: HashtagPostRow[] = rowsFor(t).filter(r => r.type === 'POST').map(r => ({
        id: r.contentId, postId: r.contentId, hashtag: t, authorId: r.authorId, titlePreview: r.titlePreview, mediaUrl: null, createdAt: r.createdAt, time: r.time,
      }))
      const older = cursor ? rows.filter(r => String(r.createdAt) < cursor) : rows
      return delay(older.slice(0, pageSize))
    },
    async hashtagUsage(tag) {
      const t = guardTag(tag)
      return delay({ tag: t, postCount: usage.get(t)?.POST ?? 0 })
    },
    async search({ prefix, scope = 'ALL', limit = 10 } = {}) {
      const p = String(prefix || '').trim().toLowerCase()
      if (!p) return delay([])
      const lim = Math.max(1, Math.min(50, Number(limit) || 10))
      return delay([...usage]
        .filter(([tag]) => tag.startsWith(p.replace(/^#+/, '')))
        .map(([tag, u]) => ({ tag, usageCount: totalOf(u, scope) }))
        .sort((a, b) => a.tag.localeCompare(b.tag))
        .slice(0, lim))
    },
  }
}

export function createTopicsMock(): { tags: TagsGateway } {
  return { tags: createTags() }
}

export function createMockGateways(): Partial<Gateways> {
  return createTopicsMock()
}
