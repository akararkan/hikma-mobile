/* =========================================================
   In-memory v2 engine — implements SearchEngineGateway and
   TagEngineGateway over a tiny NEUTRAL corpus, so Explore, the
   tag page and the composer can be previewed without a backend
   (EXPO_PUBLIC_GATEWAYS=mock). Matching is a plain substring
   test; it only has to produce the response SHAPES (highlights
   in UTF-16 units, sections in intent order, snapshot cursors).
   `control.disabled` simulates a server without v2.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import type {
  EngineContentItem, EngineSearchResponse, EngineSettings, EngineSuggestion, SearchEngineGateway, TagCard,
  TagEngineGateway, TagRef,
} from '../types/engine'

interface Doc { id: string; type: 'POST' | 'REEL'; caption: string; tags: string[]; by: string }

const CORPUS: Doc[] = [
  { id: 'd1', type: 'REEL', caption: 'Pressing olives at the old mill', tags: ['olive', 'harvest'], by: 'sara' },
  { id: 'd2', type: 'POST', caption: 'Olive oil and bread for breakfast', tags: ['olive', 'breakfast'], by: 'omar' },
  { id: 'd3', type: 'POST', caption: 'Notes on binding a small book by hand', tags: ['bookbinding', 'craft'], by: 'layla' },
  { id: 'd4', type: 'REEL', caption: 'کتێبخانەی ناو شار', tags: ['کتێبخانە'], by: 'sara' },
  { id: 'd5', type: 'POST', caption: 'مخطوطات قديمة في المكتبة', tags: ['مخطوطات'], by: 'omar' },
]

const TAGS: TagRef[] = [
  { key: 'olive', displayName: '#olive', postCount: 12400, status: 'ACTIVE' },
  { key: 'harvest', displayName: '#harvest', postCount: 3100, status: 'ACTIVE' },
  { key: 'bookbinding', displayName: '#bookbinding', postCount: 480, status: 'ACTIVE' },
  { key: 'craft', displayName: '#craft', postCount: 9800, status: 'ACTIVE' },
  { key: 'کتێبخانە', displayName: '#کتێبخانە', postCount: 210, status: 'ACTIVE' },
  { key: 'spam', displayName: '#spam', postCount: 3, status: 'RESTRICTED' },
]

const item = (d: Doc, q: string): EngineContentItem => {
  const at = d.caption.toLowerCase().indexOf(q.toLowerCase())
  return {
    contentType: d.type, id: d.id,
    author: { id: `u-${d.by}`, handle: d.by, displayName: d.by, avatarUrl: null, verified: false },
    caption: d.caption, tags: d.tags, thumbnailUrl: null, durationSec: d.type === 'REEL' ? 21 : null,
    matchedOn: at >= 0 ? ['caption'] : ['tags'],
    highlights: at >= 0 ? [{ field: 'caption', ranges: [[at, at + q.length]] }] : [],
    social: null, item: null,
  }
}

export interface EngineMockControl { disabled: boolean; degraded: boolean }

export function createEngineMock(): { searchEngine: SearchEngineGateway; tagEngine: TagEngineGateway; control: EngineMockControl } {
  const control: EngineMockControl = { disabled: false, degraded: false }
  let settings: EngineSettings = { historyEnabled: true, personalizationEnabled: true, hiddenFromSearch: false }
  let history: { query: string; at: string }[] = [{ query: 'olive', at: new Date(0).toISOString() }]
  const followed = new Set<string>()
  const off = () => { if (control.disabled) { const e: any = new Error('disabled'); e.status = 503; e.code = 'SEARCH_DISABLED'; throw e } }
  const lower = (s: string) => s.toLowerCase()

  const searchEngine: SearchEngineGateway = {
    async search(q, { type = 'all', cursor, limit = 20 } = {}) {
      off()
      const term = q.trim().replace(/^#/, '')
      const docs = CORPUS.filter(d => lower(d.caption).includes(lower(term)) || d.tags.some(t => lower(t) === lower(term)))
        .filter(d => type === 'reels' ? d.type === 'REEL' : type === 'posts' || type === 'photos' ? d.type === 'POST' : true)
      const start = cursor ? Number(cursor) || 0 : 0
      const page = docs.slice(start, start + limit)
      const sections: EngineSearchResponse['sections'] = []
      const tagHit = TAGS.find(t => lower(t.key) === lower(term))
      if (q.trim().startsWith('#') && tagHit) sections.push({ type: 'TAG_CARD', tag: { ...tagHit, following: followed.has(tagHit.key), description: null, trending: false } as TagCard })
      if (type === 'tags') sections.push({ type: 'TAGS', tags: TAGS.filter(t => lower(t.key).includes(lower(term))) })
      else if (type === 'people') sections.push({ type: 'PEOPLE', people: [...new Set(CORPUS.map(d => d.by))].filter(h => h.includes(lower(term))).map(h => ({ id: `u-${h}`, handle: h, displayName: h, avatarUrl: null, verified: false, matchedOn: 'handle' })) })
      else sections.push({ type: 'CONTENT', items: page.map(d => item(d, term)) })
      return {
        query: { raw: q, normalized: lower(term), language: 'en', intent: q.startsWith('#') ? 'TAG' : 'TOPIC', correctedFrom: null },
        sections, relatedSearches: ['olive oil', 'bookbinding'], relatedTags: TAGS.slice(0, 3), supportCard: null,
        nextCursor: start + limit < docs.length ? String(start + limit) : null,
        meta: { tookMs: 3, rankingVersion: 1, snapshotId: 'mock', queryId: 'mock-1', degraded: control.degraded, degradedStages: control.degraded ? ['fuzzy'] : [], resultCount: docs.length },
      }
    },
    async suggest(q) {
      off()
      const t = lower(q.replace(/^[#@]/, ''))
      const out: EngineSuggestion[] = TAGS.filter(x => lower(x.key).startsWith(t) && x.status === 'ACTIVE')
        .map(x => ({ type: 'TAG' as const, text: x.displayName, key: x.key, subtitle: null, count: x.postCount, avatarUrl: null }))
      return { query: q, suggestions: out, tookMs: 1 }
    },
    async trending() { off(); return { region: 'ALL', language: null, tags: TAGS.slice(0, 4).map(t => ({ type: 'TAG' as const, key: t.key, displayName: t.displayName, postCount: t.postCount, velocity: 2, pinned: false })), searches: ['olive oil'] } },
    async history() { return history },
    async clearHistory(q) { history = q ? history.filter(h => h.query !== q) : [] },
    async settings() { return settings },
    async saveSettings(patch) { settings = { ...settings, ...patch }; if (patch.historyEnabled === false) history = []; return settings },
    async feedback(events) { return { accepted: events.length } },
  }

  const tagEngine: TagEngineGateway = {
    async page(key) {
      off()
      const t = TAGS.find(x => lower(x.key) === lower(key.replace(/^#/, '')))
      if (!t) { const e: any = new Error('nf'); e.status = 404; e.code = 'TAG_NOT_FOUND'; throw e }
      return { ...t, following: followed.has(t.key), followEnabled: true, relatedTags: TAGS.filter(x => x.key !== t.key).slice(0, 3) }
    },
    async content(key, { cursor, limit = 20 } = {}) {
      off()
      const t = TAGS.find(x => lower(x.key) === lower(key.replace(/^#/, '')))!
      const docs = CORPUS.filter(d => d.tags.includes(t.key))
      const start = cursor ? Number(cursor) || 0 : 0
      return {
        tag: { ...t, following: followed.has(t.key), description: null, trending: false } as TagCard,
        items: docs.slice(start, start + limit).map(d => item(d, '')), related: TAGS.slice(0, 2),
        nextCursor: start + limit < docs.length ? String(start + limit) : null,
      }
    },
    async suggest(q) { return TAGS.filter(t => lower(t.key).startsWith(lower(q.replace(/^#/, '')))).map(t => ({ key: t.key, displayName: t.displayName, postCount: t.postCount, status: t.status })) },
    async autoSuggest(caption) { return TAGS.filter(t => lower(caption).includes(lower(t.key))).map(t => ({ key: t.key, displayName: t.displayName, confidence: 0.8, basis: 'word', postCount: t.postCount })) },
    async check(input) {
      const keys = input.tags ?? [...(input.caption ?? '').matchAll(/#(\S+)/g)].map(m => m[1]!)
      return { tags: Object.fromEntries(keys.map(k => [k, TAGS.find(t => t.key === k)?.status ?? 'ACTIVE'])), count: keys.length, max: 30 }
    },
    async follow(key) { followed.add(key) },
    async unfollow(key) { followed.delete(key) },
  }

  return { searchEngine, tagEngine, control }
}

export function createEngineMockGateways(): Partial<Gateways> {
  const m = createEngineMock()
  return { searchEngine: m.searchEngine, tagEngine: m.tagEngine }
}
