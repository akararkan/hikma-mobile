/* =========================================================
   Drafts — pure serialization (spec §3.4, §8 #30).

   A draft is what the flow needs to reopen exactly where the
   user left it: step, media references, caption, per-item
   edits, settings. It is JSON, versioned, and tolerant — a
   bad or future-version draft is dropped, never thrown.
   ========================================================= */

export type DraftKind = 'POST' | 'REEL' | 'STORY'
export const DRAFT_VERSION = 1

export interface DraftItem {
  id: string
  uri: string
  mediaKind: 'IMAGE' | 'VIDEO'
  width?: number
  height?: number
  durationMs?: number
  /** Size in bytes, name and mime of the (already prepared) file — what the upload job needs. */
  bytes?: number
  name?: string
  mime?: string
  altText?: string
  fitMode?: 'FIT' | 'FILL'
  focal?: { x: number; y: number }
  /** Set by `markMissing` when the file was removed from the gallery / cache. */
  missing?: boolean
}

export interface DraftData {
  items: DraftItem[]
  caption: string
  audience: string
  locationName?: string
  settings: { commentsOff: boolean; hideLikeCount: boolean; allowDownload: boolean }
  /** CF-MD's layout choice, passed through untouched. */
  layout?: Record<string, unknown> | null
}

export interface Draft {
  id: string
  accountId: string
  kind: DraftKind
  /** Step slug within the kind (pick, edit, layout, details…). */
  step: string
  data: DraftData
  updatedAt: number
  v: number
}

export const emptyData = (): DraftData => ({
  items: [], caption: '', audience: 'PUBLIC',
  settings: { commentsOff: false, hideLikeCount: false, allowDownload: false },
  layout: null,
})

export const draftKey = (accountId: string) => `nibras_drafts_v${DRAFT_VERSION}:${accountId}`
/** Where a device keeps the ids of drafts it deleted, with when (ms), until the server confirms the delete. */
export const draftGoneKey = (accountId: string) => `${draftKey(accountId)}:gone`

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown, d = '') => (typeof x === 'string' ? x : d)
const bool = (x: unknown, d = false) => (typeof x === 'boolean' ? x : d)

function cleanItem(x: unknown): DraftItem | null {
  if (!isObj(x) || typeof x.id !== 'string' || typeof x.uri !== 'string') return null
  const mediaKind = x.mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE'
  const out: DraftItem = { id: x.id, uri: x.uri, mediaKind }
  if (typeof x.width === 'number') out.width = x.width
  if (typeof x.height === 'number') out.height = x.height
  if (typeof x.durationMs === 'number') out.durationMs = x.durationMs
  if (typeof x.bytes === 'number') out.bytes = x.bytes
  if (typeof x.name === 'string') out.name = x.name
  if (typeof x.mime === 'string') out.mime = x.mime
  if (typeof x.altText === 'string') out.altText = x.altText
  if (x.fitMode === 'FIT' || x.fitMode === 'FILL') out.fitMode = x.fitMode
  if (isObj(x.focal) && typeof x.focal.x === 'number' && typeof x.focal.y === 'number') out.focal = { x: x.focal.x, y: x.focal.y }
  if (x.missing === true) out.missing = true
  return out
}

export function cleanData(x: unknown): DraftData {
  const d = emptyData()
  if (!isObj(x)) return d
  d.items = Array.isArray(x.items) ? x.items.map(cleanItem).filter((i): i is DraftItem => !!i) : []
  d.caption = str(x.caption)
  d.audience = str(x.audience, 'PUBLIC')
  if (typeof x.locationName === 'string' && x.locationName) d.locationName = x.locationName
  if (isObj(x.settings)) {
    d.settings = {
      commentsOff: bool(x.settings.commentsOff), hideLikeCount: bool(x.settings.hideLikeCount), allowDownload: bool(x.settings.allowDownload),
    }
  }
  d.layout = isObj(x.layout) ? x.layout : null
  return d
}

export function serializeDrafts(drafts: Draft[]): string {
  return JSON.stringify({ v: DRAFT_VERSION, drafts })
}

export function deserializeDrafts(raw: string | null | undefined, accountId: string): Draft[] {
  if (!raw) return []
  let data: unknown
  try { data = JSON.parse(raw) } catch { return [] }
  if (!isObj(data) || data.v !== DRAFT_VERSION || !Array.isArray(data.drafts)) return []
  const out: Draft[] = []
  for (const d of data.drafts as unknown[]) {
    if (!isObj(d) || typeof d.id !== 'string') continue
    if (d.accountId !== accountId) continue
    if (d.kind !== 'POST' && d.kind !== 'REEL' && d.kind !== 'STORY') continue
    out.push({
      id: d.id, accountId, kind: d.kind, step: str(d.step, 'pick'),
      data: cleanData(d.data), updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0, v: DRAFT_VERSION,
    })
  }
  return sortDrafts(out)
}

/** Newest first. */
export const sortDrafts = (drafts: Draft[]): Draft[] => [...drafts].sort((a, b) => b.updatedAt - a.updatedAt)

/** Insert or replace by id, newest first. */
export function upsertDraft(drafts: Draft[], draft: Draft): Draft[] {
  return sortDrafts([...drafts.filter(d => d.id !== draft.id), draft])
}
export const removeDraft = (drafts: Draft[], id: string): Draft[] => drafts.filter(d => d.id !== id)

/** True when there is nothing worth saving — a flow with no media and no text closes without asking. */
export function isEmptyDraft(d: DraftData): boolean {
  return d.items.length === 0 && d.caption.trim() === ''
}

/** Mark items whose files vanished (deleted from the gallery, pruned cache) instead of failing on open. */
export function markMissing(draft: Draft, exists: (uri: string) => boolean): Draft {
  let changed = false
  const items = draft.data.items.map(i => {
    const missing = !exists(i.uri)
    if (!!i.missing === missing) return i
    changed = true
    return { ...i, missing }
  })
  return changed ? { ...draft, data: { ...draft.data, items } } : draft
}

export const hasMissing = (d: DraftData): boolean => d.items.some(i => i.missing)

/* ---------- drafts from the SERVER (cross-device) ---------- */

export interface ServerDraft { id: string; kind: string; data: unknown; updatedAt: string | number }

/** The server answers `{ items: [...] }` (paged) or a bare array on older builds. */
export function serverDraftsOf(body: unknown): ServerDraft[] {
  const list = Array.isArray(body) ? body : isObj(body) && Array.isArray(body.items) ? body.items : []
  return list.filter((d): d is ServerDraft => isObj(d) && typeof d.id === 'string' && typeof d.kind === 'string')
}

/** A server draft as a local one, or null when it is not a draft this app can open. */
export function draftFromServer(s: ServerDraft, accountId: string): Draft | null {
  if (s.kind !== 'POST' && s.kind !== 'REEL' && s.kind !== 'STORY') return null
  const raw = isObj(s.data) ? s.data : {}
  const at = typeof s.updatedAt === 'number' ? s.updatedAt : Date.parse(String(s.updatedAt))
  return {
    id: s.id, accountId, kind: s.kind, step: str(raw.step, 'pick'),
    data: cleanData(raw), updatedAt: Number.isFinite(at) ? at : 0, v: DRAFT_VERSION,
  }
}

export interface DraftMerge { drafts: Draft[]; changed: boolean; /** ids that came from the server and need their files checked on this device */ fromServer: string[] }

/**
 * Newest-wins merge of the device's drafts with the server's. A draft only on the server is added; the same id on both
 * keeps whichever was edited last. Drafts only on this device are kept — the server has no delete log, so "absent
 * there" cannot be told from "never synced". `gone` holds the ids this device deleted (its own delete log): the server
 * copy of one of those is not brought back, even when the server delete has not gone through yet. Pure.
 */
export function mergeServerDrafts(local: Draft[], remote: ServerDraft[], accountId: string, gone: ReadonlySet<string> = new Set()): DraftMerge {
  const byId = new Map(local.map(d => [d.id, d] as const))
  const fromServer: string[] = []
  let changed = false
  for (const s of remote) {
    const r = draftFromServer(s, accountId)
    if (!r || gone.has(r.id)) continue
    const mine = byId.get(r.id)
    if (!mine) { byId.set(r.id, r); fromServer.push(r.id); changed = true; continue }
    if (r.updatedAt > mine.updatedAt) { byId.set(r.id, r); fromServer.push(r.id); changed = true }
  }
  return { drafts: changed ? sortDrafts([...byId.values()]) : local, changed, fromServer }
}
