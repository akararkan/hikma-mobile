/* =========================================================
   v2 engine server-state — TanStack Query keys and hooks over
   `api.searchEngine` / `api.tagEngine`.

   Results are paged with the engine's opaque cursor (a Redis
   snapshot, falling back to keyset after expiry). The first page
   also carries what only it has — the query analysis, related
   searches / tags, the support card and the meta — so the hook
   returns it beside the flattened rows.

   Rows are a flat, de-duplicated union so one FlashList can render
   tag cards, content, people and tags with `getItemType`.
   ========================================================= */
import React from 'react'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery, type Page } from '@/shared/query/hooks'
import { engineTypeOf, filterParams, sanitizeQuery, type EngineFilters, type ExploreTab } from '../lib/tabs'
import type {
  EngineContentItem, EnginePerson, EngineQueryInfo, EngineMeta, EngineSearchResponse, EngineSettings,
  EngineSuggestion, TagCard, TagRef,
} from '../types/engine'

export type EngineRow =
  | { kind: 'tagcard'; key: string; tag: TagCard }
  | { kind: 'content'; key: string; item: EngineContentItem; position: number }
  | { kind: 'person'; key: string; person: EnginePerson }
  | { kind: 'tag'; key: string; tag: TagRef }

export const engineKeys = {
  all: ['search', 'v2'] as const,
  results: (q: string, tab: ExploreTab, f: EngineFilters) => [...engineKeys.all, 'results', tab, q, f.time, f.sort, f.language] as const,
  suggest: (q: string) => [...engineKeys.all, 'suggest', q] as const,
  trending: (lang: string) => [...engineKeys.all, 'trending', lang] as const,
  history: () => [...engineKeys.all, 'history'] as const,
  settings: () => [...engineKeys.all, 'settings'] as const,
  tag: (key: string) => ['tags', 'v2', key] as const,
  tagContent: (key: string, tab: string, type: string) => ['tags', 'v2', key, 'content', tab, type] as const,
  tagSuggest: (q: string) => ['tags', 'v2', 'suggest', q] as const,
}

interface FirstPage {
  query: EngineQueryInfo
  relatedSearches: string[]
  relatedTags: TagRef[]
  supportCard: EngineSearchResponse['supportCard']
  meta: EngineMeta
}
type EnginePage = Page<EngineRow> & Partial<FirstPage>

/** Flatten sections into rows. `base` = how many content rows already precede this page (feedback position). */
export function rowsOf(res: EngineSearchResponse, base = 0): EngineRow[] {
  const rows: EngineRow[] = []
  let pos = base
  for (const s of res.sections) {
    if (s.type === 'TAG_CARD') rows.push({ kind: 'tagcard', key: `tc:${s.tag.key}`, tag: s.tag })
    else if (s.type === 'CONTENT') for (const item of s.items) rows.push({ kind: 'content', key: `c:${item.contentType}:${item.id}`, item, position: pos++ })
    else if (s.type === 'PEOPLE') for (const person of s.people) rows.push({ kind: 'person', key: `p:${person.id}`, person })
    else if (s.type === 'TAGS') for (const tag of s.tags) rows.push({ kind: 'tag', key: `t:${tag.key}`, tag })
  }
  return rows
}

/** Search results for one engine tab. Idle while `q` is blank or the tab is not an engine tab. */
export function useEngineResults(q: string, tab: ExploreTab, filters: EngineFilters, opts: { enabled?: boolean; limit?: number } = {}) {
  const term = sanitizeQuery(q)
  const type = engineTypeOf(tab)
  const counted = React.useRef(0)
  const r = useApiInfinite<EngineRow>(
    engineKeys.results(term, tab, filters),
    async (cursor, signal) => {
      const res = await api.searchEngine.search(term, { type: type ?? 'all', ...filterParams(filters), cursor, limit: opts.limit ?? 20, signal })
      const rows = rowsOf(res, cursor ? counted.current : 0)
      counted.current = (cursor ? counted.current : 0) + rows.filter(x => x.kind === 'content').length
      const page: EnginePage = { items: rows, nextCursor: res.nextCursor }
      if (!cursor) Object.assign(page, { query: res.query, relatedSearches: res.relatedSearches, relatedTags: res.relatedTags, supportCard: res.supportCard, meta: res.meta })
      return page
    },
    { enabled: !!term && !!type && opts.enabled !== false, staleTime: 60_000 },
  )
  const seen = new Set<string>()
  const items = r.items.filter(x => { if (seen.has(x.key)) return false; seen.add(x.key); return true })
  const first = (r.query.data?.pages as EnginePage[] | undefined)?.[0]
  return {
    ...r,
    items,
    info: first ?? null,
    meta: first?.meta ?? null,
    /** `visibility-gate` degraded = the page is empty ON PURPOSE (fail-closed): never an empty state. */
    failedClosed: !!first?.meta?.degradedStages?.includes('visibility-gate'),
    degraded: !!first?.meta?.degraded,
  }
}

export function useEngineSuggest(q: string, opts: { enabled?: boolean } = {}) {
  const term = sanitizeQuery(q)
  const r = useApiQuery<EngineSuggestion[]>(
    engineKeys.suggest(term),
    async signal => (await api.searchEngine.suggest(term, { limit: 8, signal })).suggestions,
    { enabled: opts.enabled !== false && !!term, staleTime: 30_000, retry: false },
  )
  return { ...r, suggestions: r.data ?? [] }
}

/** Recent searches for the empty field (`q=` blank returns the viewer's own history). */
export function useEngineRecents(enabled = true) {
  const r = useApiQuery<EngineSuggestion[]>(
    [...engineKeys.all, 'recents'],
    async signal => (await api.searchEngine.suggest('', { types: ['RECENT'], limit: 10, signal })).suggestions,
    { enabled, staleTime: 15_000, retry: false },
  )
  return { ...r, recents: r.data ?? [] }
}

export function useEngineTrending(language = 'any', enabled = true) {
  return useApiQuery(
    engineKeys.trending(language),
    signal => api.searchEngine.trending({ language: language === 'any' ? undefined : language, limit: 12, signal }),
    { enabled, staleTime: 5 * 60_000, retry: false },
  )
}

export function useSearchHistory(enabled = true) {
  const r = useApiQuery(engineKeys.history(), signal => api.searchEngine.history({ limit: 50, signal }), { enabled, staleTime: 10_000 })
  const clear = useApiMutation((q: string | undefined) => api.searchEngine.clearHistory(q), { invalidate: [engineKeys.history(), [...engineKeys.all, 'recents']] })
  return { ...r, rows: r.data ?? [], clear }
}

export function useSearchSettings(enabled = true) {
  const r = useApiQuery<EngineSettings>(engineKeys.settings(), signal => api.searchEngine.settings({ signal }), { enabled, staleTime: 30_000 })
  const save = useApiMutation((patch: Partial<EngineSettings>) => api.searchEngine.saveSettings(patch), {
    invalidate: [engineKeys.settings(), engineKeys.history(), [...engineKeys.all, 'results']],
  })
  return { ...r, settings: r.data, save }
}
