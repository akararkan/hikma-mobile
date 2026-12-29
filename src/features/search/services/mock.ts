/* =========================================================
   In-memory unified-search adapter — implements SearchGateway
   over a small seeded corpus of all seven entity types.

   Mirrors the server's paging rules:
   · stream()  enters cursor mode (head sentinel) and returns an
     opaque `nextCursor`; '' ends the set;
   · page()    is offset paging and never returns a nextCursor;
   · query()   is the raw endpoint — no cursor in, no cursor out;
   · blank queries short-circuit to an empty envelope;
   · size is clamped to 1..100;
   · `types` restricts the corpus (unknown tokens are ignored; if
     nothing valid is left every type is searched).
   `control.degraded` simulates the index being down (200 with
   `degraded: true`); `control.error` makes the next call throw.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { searchHit } from '@/shared/api/adapters.js'
import type { ApiError } from '@/shared/api/http.js'
import type { SearchGateway, SearchResponse, SearchResult } from '../types'
import { createEngineMockGateways } from './engineMock'

const SEARCH_TYPES = ['POST', 'REEL', 'QUESTION', 'ANSWER', 'RESEARCH', 'USER', 'SOUND']
const CURSOR_HEAD = 'head'

interface Doc {
  contentType: string
  contentId: string
  parentId?: string
  titlePreview: string
  authorUsername: string
  authorName: string
  minutesAgo: number
}

const CORPUS: Doc[] = [
  { contentType: 'POST', contentId: 'p-101', titlePreview: 'The ethics of citation in classical scholarship', authorUsername: 'aisha.karim', authorName: 'Aisha Karim', minutesAgo: 120 },
  { contentType: 'POST', contentId: 'p-88', titlePreview: 'Chain comparison sheet for the isnad working group', authorUsername: 'maryam.n', authorName: 'Maryam Nasser', minutesAgo: 600 },
  { contentType: 'POST', contentId: 'p-60', titlePreview: 'Notes from this week\'s reading circle on manuscripts', authorUsername: 'omar.h', authorName: 'Omar Haddad', minutesAgo: 2000 },
  { contentType: 'REEL', contentId: 'r-31', titlePreview: 'Reading a 12th-century codex', authorUsername: 'yusuf.t', authorName: 'Yusuf Tahir', minutesAgo: 900 },
  { contentType: 'REEL', contentId: 'r-12', titlePreview: 'Binding techniques of the Abbasid period', authorUsername: 'layla.s', authorName: 'Layla Saleh', minutesAgo: 4000 },
  { contentType: 'QUESTION', contentId: 'q-17', titlePreview: 'How should variant readings be cited?', authorUsername: 'omar.h', authorName: 'Omar Haddad', minutesAgo: 1500 },
  { contentType: 'QUESTION', contentId: 'q-3', titlePreview: 'What is an ijaza and who may grant one?', authorUsername: 'layla.s', authorName: 'Layla Saleh', minutesAgo: 8000 },
  { contentType: 'ANSWER', contentId: 'a-4', parentId: 'q-17', titlePreview: 'Cite the witness siglum first, then the folio', authorUsername: 'yusuf.t', authorName: 'Yusuf Tahir', minutesAgo: 1400 },
  { contentType: 'RESEARCH', contentId: 'r-9', titlePreview: 'Dating methods for undated codices', authorUsername: 'aisha.karim', authorName: 'Aisha Karim', minutesAgo: 20000 },
  { contentType: 'RESEARCH', contentId: 'r-4', titlePreview: 'Isnad criticism and the problem of mursal reports', authorUsername: 'yusuf.t', authorName: 'Yusuf Tahir', minutesAgo: 30000 },
  { contentType: 'USER', contentId: 'u-aisha', titlePreview: 'Aisha Karim', authorUsername: 'aisha.karim', authorName: 'Aisha Karim', minutesAgo: 90000 },
  { contentType: 'USER', contentId: 'u-yusuf', titlePreview: 'Yusuf Tahir', authorUsername: 'yusuf.t', authorName: 'Yusuf Tahir', minutesAgo: 90000 },
  { contentType: 'SOUND', contentId: 's-2', titlePreview: 'Evening recitation (soft)', authorUsername: '', authorName: 'Qari Ahmad', minutesAgo: 50000 },
]

export interface SearchMockOptions { now?: () => number }
export interface SearchMockControl { degraded: boolean; error: ApiError | null }

const clampSize = (n: unknown) => Math.max(1, Math.min(100, Number(n) || 20))

export function createSearchMock(opts: SearchMockOptions = {}): SearchGateway & { control: SearchMockControl } {
  const now = opts.now ?? Date.now
  const control: SearchMockControl = { degraded: false, error: null }

  const hits = new Map<string, SearchResult>(CORPUS.map(d => [d.contentType + d.contentId, searchHit({
    contentType: d.contentType, contentId: d.contentId, parentId: d.parentId, titlePreview: d.titlePreview,
    authorUsername: d.authorUsername, authorName: d.authorName, createdAt: new Date(now() - d.minutesAgo * 60_000).toISOString(),
  }) as SearchResult]))

  const empty = (q: string, page: number, size: number): SearchResponse => ({ query: q || '', types: [], results: [], page, size, degraded: false, nextCursor: '' })

  /** Score = how many query words hit, title hits weighted over author hits. */
  function rank(q: string, types?: string[]): SearchResult[] {
    const valid = (types || []).filter(t => SEARCH_TYPES.includes(t))
    const searched = valid.length ? valid : SEARCH_TYPES
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const scored: SearchResult[] = []
    for (const h of hits.values()) {
      if (!searched.includes(h.contentType)) continue
      const title = h.titlePreview.toLowerCase()
      const who = `${h.authorUsername} ${h.authorName}`.toLowerCase()
      let score = 0
      for (const w of words) score += (title.includes(w) ? 2 : 0) + (who.includes(w) ? 1 : 0)
      if (score > 0) scored.push({ ...h, score })
    }
    return scored.sort((a, b) => b.score - a.score || a.contentId.localeCompare(b.contentId))
  }

  function run(q: string, { types, size, cursor, page }: { types?: string[]; size: number; cursor?: string | null; page: number }): SearchResponse {
    if (control.error) { const e = control.error; control.error = null; throw e }
    const searched = (types || []).filter(t => SEARCH_TYPES.includes(t))
    const base = { query: q, types: searched.length ? searched : SEARCH_TYPES, size, degraded: control.degraded }
    if (control.degraded) return { ...base, page, nextCursor: '', results: [] }
    const all = rank(q, types)
    if (cursor) {
      // Unparseable → head (the documented sentinel).
      const m = /^c:(\d+)$/.exec(cursor)
      const start = m ? Number(m[1]) : 0
      const end = start + size
      return { ...base, page: 0, nextCursor: end < all.length ? `c:${end}` : '', results: all.slice(start, end) }
    }
    return { ...base, page, nextCursor: '', results: all.slice(page * size, page * size + size) }
  }

  return {
    SEARCH_TYPES,
    CURSOR_HEAD,
    hitHref(hit) {
      if (!hit) return null
      switch (hit.contentType) {
        case 'POST':
        case 'REEL': return `/posts/${hit.contentId}`
        case 'QUESTION': return `/qna/${hit.contentId}`
        case 'ANSWER': return hit.parentId ? `/qna/${hit.parentId}#answer-${hit.contentId}` : null
        case 'RESEARCH': return `/research/${hit.contentId}`
        case 'USER': return `/u/${hit.contentId}`
        case 'SOUND': return `/explore?sound=${hit.contentId}`
        default: return null
      }
    },
    async stream(q, { types, cursor, size = 20 } = {}) {
      const sz = clampSize(size)
      if (!q || !q.trim()) return empty(q, 0, sz)
      return run(q, { types, size: sz, cursor: cursor || CURSOR_HEAD, page: 0 })
    },
    async page(q, { types, page = 0, size = 20 } = {}) {
      const sz = clampSize(size)
      if (!q || !q.trim()) return empty(q, page, sz)
      return run(q, { types, size: sz, cursor: null, page: Math.max(0, Number(page) || 0) })
    },
    async query(q, { types, cursor, page = 0, size = 20 } = {}) {
      const sz = clampSize(size)
      if (!q || !q.trim()) return empty(q, page, sz)
      return run(q, { types, size: sz, cursor, page })
    },
    control,
  }
}

export function createMockGateways(opts: SearchMockOptions = {}): Partial<Gateways> {
  return { search: createSearchMock(opts), ...createEngineMockGateways() }
}
