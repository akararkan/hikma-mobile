/* =========================================================
   Composer tag suggestions: the v2 engine when the server has it
   (ACTIVE tags only, language-aware, with post counts), the legacy
   prefix catalogue otherwise — so every composer keeps working on an
   older server and nothing in the composer needs to know which one
   answered.
   ========================================================= */
import { api } from '@/shared/api'
import { engineGate } from '../services/gate'

export interface TagSuggestionRow { tag: string; usageCount: number }

/** Prefix suggestions for the tag being typed. Never throws for the v2 path: a v2 failure falls back to legacy. */
export async function suggestTags(prefix: string, opts: { scope?: string; limit?: number } = {}): Promise<TagSuggestionRow[]> {
  const q = String(prefix || '').replace(/^[#＃﹟]+/, '').trim()
  if (!q) return []
  const limit = opts.limit ?? 8
  if (engineGate.isOn()) {
    try {
      const rows = await api.tagEngine.suggest(q, { limit })
      return rows.map(r => ({ tag: r.key, usageCount: r.postCount }))
    } catch { /* fall through to the legacy catalogue */ }
  }
  const rows = await api.tags.search({ prefix: q, scope: opts.scope ?? 'POST', limit } as any) as { tag: string; usageCount: number }[]
  return rows ?? []
}
