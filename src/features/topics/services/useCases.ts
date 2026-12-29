/* =========================================================
   Tags use cases — dependency-injected, React-free.
   Tag helpers mirror the server's normalisation.
   ========================================================= */
import type { TagScope, TagSuggestion, TagsGateway } from '../types'

/** Server-mirroring tag normalisation: trim, strip '#', lowercase, cap 100 chars, dedupe, max 30. */
export function normalizeTagList(list: readonly string[] | undefined): string[] {
  const seen = new Set<string>()
  for (const raw of list || []) {
    const t = String(raw || '').trim().replace(/^#+/, '').toLowerCase().slice(0, 100)
    if (t) seen.add(t)
    if (seen.size >= 30) break
  }
  return [...seen]
}

/** Chip-input autocomplete: suggestions not already chosen, most-used first. */
export async function suggestTags(
  gw: TagsGateway, prefix: string, chosen: readonly string[] = [], scope: TagScope | string = 'ALL', limit = 8,
): Promise<TagSuggestion[]> {
  const taken = new Set(normalizeTagList(chosen))
  const rows = await gw.search({ prefix, scope, limit: limit + taken.size })
  return rows.filter(r => !taken.has(r.tag)).sort((a, b) => b.usageCount - a.usageCount).slice(0, limit)
}
