/* =========================================================
   Tag & search engine v2 — HTTP driver (backend docs/search/
   TAG_SEARCH.md §7).

   PATHS. The legacy `GET /api/v1/search` (Elasticsearch fan-out)
   and `GET /api/v1/tags/{tag}/content` keep their paths; v2 answers
   `/api/v1/search/v2` always and the tag content route only when the
   request carries `v=2`. Everything else is at the spec's own paths.

   FAILURE. A server without v2 (older build, or
   `nibras.search.enabled=false` → 503 SEARCH_DISABLED) is reported to
   the engine gate so Explore falls back to the legacy engine
   silently; see lib/engineGate.ts. Errors are NOT swallowed here —
   callers decide.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { assetUrl } from '@/shared/api/config.js'
import { engineGate } from '@/features/search/services/gate'
import { sanitizeQuery } from '@/features/search/lib/tabs'

const arr = (v) => (Array.isArray(v) ? v : [])
const str = (v) => (typeof v === 'string' ? v : '')
const abs = (u) => (u ? assetUrl(u) : null)

function author(a) {
  if (!a) return null
  return {
    id: String(a.id ?? ''), handle: str(a.handle), displayName: str(a.displayName) || str(a.handle),
    avatarUrl: abs(a.avatarUrl), verified: !!a.verified,
  }
}

const tagRef = (t) => ({
  key: str(t?.key), displayName: str(t?.displayName) || `#${str(t?.key)}`,
  postCount: Number(t?.postCount) || 0, status: str(t?.status) || 'ACTIVE',
})

const tagCard = (t) => ({
  ...tagRef(t), following: !!t?.following, description: t?.description && typeof t.description === 'object' ? t.description : null,
  trending: !!t?.trending,
})

function content(i) {
  return {
    contentType: i?.contentType === 'REEL' ? 'REEL' : 'POST',
    id: String(i?.id ?? ''),
    author: author(i?.author),
    caption: str(i?.caption),
    tags: arr(i?.tags).map(String),
    thumbnailUrl: abs(i?.thumbnailUrl),
    durationSec: i?.durationSec == null ? null : Number(i.durationSec),
    matchedOn: arr(i?.matchedOn).map(String),
    highlights: arr(i?.highlights).map(h => ({
      field: str(h?.field),
      ranges: arr(h?.ranges).filter(r => Array.isArray(r) && r.length >= 2).map(r => [Number(r[0]), Number(r[1])]),
    })),
    social: i?.social ? { label: str(i.social.label), count: Number(i.social.count) || 0 } : null,
    item: i?.item ?? null,
  }
}

function section(s) {
  switch (s?.type) {
    case 'TAG_CARD': return s.tag ? { type: 'TAG_CARD', tag: tagCard(s.tag) } : null
    case 'CONTENT': return { type: 'CONTENT', items: arr(s.items).map(content).filter(i => i.id) }
    case 'PEOPLE': return {
      type: 'PEOPLE',
      people: arr(s.people).map(p => ({
        id: String(p.id ?? ''), handle: str(p.handle), displayName: str(p.displayName) || str(p.handle),
        avatarUrl: abs(p.avatarUrl), verified: !!p.verified, matchedOn: str(p.matchedOn),
      })).filter(p => p.id),
    }
    case 'TAGS': return { type: 'TAGS', tags: arr(s.tags).map(tagRef).filter(t => t.key) }
    default: return null            // an unknown section type from a newer server is skipped, never a crash
  }
}

function searchResponse(r, q) {
  const meta = r?.meta || {}
  return {
    query: {
      raw: str(r?.query?.raw) || q, normalized: str(r?.query?.normalized), language: r?.query?.language ?? null,
      intent: str(r?.query?.intent) || 'TOPIC', correctedFrom: r?.query?.correctedFrom ?? null,
    },
    sections: arr(r?.sections).map(section).filter(Boolean),
    relatedSearches: arr(r?.relatedSearches).map(String),
    relatedTags: arr(r?.relatedTags).map(tagRef).filter(t => t.key),
    supportCard: r?.supportCard?.key ? {
      key: String(r.supportCard.key), messageKey: str(r.supportCard.messageKey),
      language: r.supportCard.language || null, title: r.supportCard.title || null, body: r.supportCard.body || null,
      /* Only https: and tel: links are accepted by the admin editor; checked again here before anything opens. */
      linkUrl: /^(https:|tel:)/i.test(String(r.supportCard.linkUrl || '')) ? String(r.supportCard.linkUrl) : null,
      linkLabel: r.supportCard.linkLabel || null,
    } : null,
    nextCursor: r?.nextCursor || null,
    meta: {
      tookMs: Number(meta.tookMs) || 0, rankingVersion: Number(meta.rankingVersion) || 0, snapshotId: meta.snapshotId ?? null,
      queryId: meta.queryId == null ? null : String(meta.queryId), degraded: !!meta.degraded,
      degradedStages: arr(meta.degradedStages).map(String), resultCount: Number(meta.resultCount) || 0,
    },
  }
}

/** Run a v2 call and keep the gate informed. */
async function guarded(fn) {
  try {
    const res = await fn()
    engineGate.ok()
    return res
  } catch (e) {
    engineGate.report(e)
    throw e
  }
}

const enc = encodeURIComponent

export const searchEngine = {
  search(q, { type, time, sort, language, cursor, limit = 20, signal } = {}) {
    const term = sanitizeQuery(q)
    return guarded(async () => searchResponse(await http.get('/api/v1/search/v2', {
      q: term, type: type && type !== 'all' ? type : undefined, time, sort, language,
      cursor: cursor || undefined, limit: Math.max(1, Math.min(50, Number(limit) || 20)),
    }, { signal }), term))
  },

  suggest(q, { types, limit = 8, signal } = {}) {
    return guarded(async () => {
      const r = await http.get('/api/v1/search/suggest', {
        q: sanitizeQuery(q), types: types?.length ? types.join(',') : undefined, limit,
      }, { signal })
      return {
        query: str(r?.query), tookMs: Number(r?.tookMs) || 0,
        suggestions: arr(r?.suggestions).map(s => ({
          type: s.type, text: str(s.text), key: s.key ?? null, subtitle: s.subtitle ?? null,
          count: Number(s.count) || 0, avatarUrl: abs(s.avatarUrl),
        })).filter(s => s.text),
      }
    })
  },

  trending({ language, limit = 12, signal } = {}) {
    return guarded(async () => {
      const r = await http.get('/api/v1/search/trending', { language, limit }, { signal })
      return {
        region: str(r?.region) || 'ALL', language: r?.language ?? null,
        tags: arr(r?.tags).map(t => ({
          type: 'TAG', key: str(t.key), displayName: str(t.displayName) || `#${str(t.key)}`,
          postCount: Number(t.postCount) || 0, velocity: Number(t.velocity) || 0, pinned: !!t.pinned,
        })).filter(t => t.key),
        searches: arr(r?.searches).map(String),
      }
    })
  },

  async history({ limit = 20, signal } = {}) {
    const rows = await http.get('/api/v1/search/history', { limit }, { signal })
    return arr(rows).map(h => ({ query: str(h.query), at: str(h.at) })).filter(h => h.query)
  },

  async clearHistory(q) {
    await http.del(q ? `/api/v1/search/history?q=${enc(q)}` : '/api/v1/search/history')
  },

  async settings({ signal } = {}) {
    const s = await http.get('/api/v1/search/settings', undefined, { signal })
    return { historyEnabled: s?.historyEnabled !== false, personalizationEnabled: s?.personalizationEnabled !== false, hiddenFromSearch: !!s?.hiddenFromSearch }
  },

  async saveSettings(patch) {
    const body = {}
    for (const k of ['historyEnabled', 'personalizationEnabled', 'hiddenFromSearch']) if (typeof patch?.[k] === 'boolean') body[k] = patch[k]
    const s = await http.put('/api/v1/search/settings', body)
    return { historyEnabled: s?.historyEnabled !== false, personalizationEnabled: s?.personalizationEnabled !== false, hiddenFromSearch: !!s?.hiddenFromSearch }
  },

  async feedback(events) {
    const r = await http.post('/api/v1/search/feedback', { events })
    return { accepted: Number(r?.accepted) || 0 }
  },
}

export const tagEngine = {
  page(key, { signal } = {}) {
    return guarded(async () => {
      const r = await http.get(`/api/v1/tags/${enc(key)}`, undefined, { signal })
      return {
        key: str(r?.key), displayName: str(r?.displayName) || `#${str(r?.key)}`, status: str(r?.status) || 'ACTIVE',
        postCount: Number(r?.postCount) || 0, following: !!r?.following, followEnabled: r?.followEnabled !== false,
        relatedTags: arr(r?.relatedTags).map(tagRef).filter(t => t.key),
      }
    })
  },

  content(key, { tab = 'top', type, cursor, limit = 20, signal } = {}) {
    return guarded(async () => {
      const r = await http.get(`/api/v1/tags/${enc(key)}/content`, {
        v: 2, tab, type: type && type !== 'all' ? type : undefined, cursor: cursor || undefined, limit,
      }, { signal })
      return {
        tag: tagCard(r?.tag), items: arr(r?.items).map(content).filter(i => i.id),
        related: arr(r?.related).map(tagRef).filter(t => t.key), nextCursor: r?.nextCursor || null,
      }
    })
  },

  async suggest(q, { limit = 8, signal } = {}) {
    const rows = await http.get('/api/v1/tags/suggest', { q, limit }, { signal })
    return arr(rows).map(t => ({
      key: str(t.key), displayName: str(t.displayName) || `#${str(t.key)}`, postCount: Number(t.postCount) || 0, status: str(t.status) || 'ACTIVE',
    })).filter(t => t.key)
  },

  async autoSuggest(caption, { signal } = {}) {
    const r = await http.post('/api/v1/tags/auto-suggest', { caption }, { signal })
    return arr(r?.suggestions).map(s => ({
      key: str(s.key), displayName: str(s.displayName) || `#${str(s.key)}`, confidence: Number(s.confidence) || 0,
      basis: str(s.basis), postCount: Number(s.postCount) || 0,
    })).filter(s => s.key)
  },

  async check({ caption, tags } = {}, { signal } = {}) {
    const r = await http.post('/api/v1/tags/check', caption != null ? { caption } : { tags: tags || [] }, { signal })
    return { tags: r?.tags && typeof r.tags === 'object' ? r.tags : {}, count: Number(r?.count) || 0, max: Number(r?.max) || 30 }
  },

  async follow(key) { await http.post(`/api/v1/tags/${enc(key)}/follow`) },
  async unfollow(key) { await http.del(`/api/v1/tags/${enc(key)}/follow`) },
}
