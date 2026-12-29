/* Pure draft-merge rule (newest updatedAt wins) — no React Native, unit-tested. */

export interface TextDraft { body: string; updatedAt: number; replyToId?: string | null }

export const ms = (iso: string | null | undefined) => {
  const n = iso ? Date.parse(iso) : NaN
  return Number.isFinite(n) ? n : 0
}

/** Pick the newer of a local and a server draft (server shape: { body, updatedAt ISO }). */
export function newerDraft(local: TextDraft | null, server: { body?: string; updatedAt?: string | null } | null): { body: string; source: 'local' | 'server' } | null {
  const sBody = server?.body || ''
  const sAt = ms(server?.updatedAt)
  if (local && (!sBody || local.updatedAt > sAt)) return { body: local.body, source: 'local' }
  if (sBody) return { body: sBody, source: 'server' }
  return null
}
