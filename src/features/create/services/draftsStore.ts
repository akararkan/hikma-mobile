/* =========================================================
   Local drafts (per account) with best-effort server sync.

   The device copy is the truth for editing; the server copy
   (PUT /api/v1/drafts/{id}) only lets a draft follow the user
   to another phone. A server without drafts is fine.
   ========================================================= */
import { storage } from '@/shared/storage/storage'
import {
  deserializeDrafts, draftGoneKey, draftKey, markMissing, mergeServerDrafts, removeDraft, serverDraftsOf, serializeDrafts, upsertDraft,
  type Draft,
} from '../lib/drafts.ts'
import { getInfoAsync } from '@/shared/device/file-system-legacy'
import { publishJobsApi } from './publishJobsApi'
import { isUuid } from '@/shared/api/uuid.js'

const listeners = new Set<() => void>()
const cache = new Map<string, Draft[]>()
const lastPull = new Map<string, number>()
const PULL_EVERY_MS = 60_000

const read = (accountId: string): Draft[] => {
  const hit = cache.get(accountId)
  if (hit) return hit
  const drafts = deserializeDrafts(storage.getItem(draftKey(accountId)), accountId)
  cache.set(accountId, drafts)
  return drafts
}
const write = (accountId: string, drafts: Draft[]) => {
  cache.set(accountId, drafts)
  try { storage.setItem(draftKey(accountId), serializeDrafts(drafts)) } catch { /* storage full: keep the in-memory copy */ }
  for (const l of listeners) l()
}

/* The device's own delete log: id → when. A server delete that failed (offline, server down) is retried on the next
   pull, and until it succeeds the server copy is never merged back in — before this, a deleted draft reappeared within
   a minute. Entries older than GONE_KEEP_MS are dropped (the server has long since confirmed or expired them). */
const GONE_KEEP_MS = 30 * 24 * 3600_000
const readGone = (accountId: string): Record<string, number> => {
  try {
    const raw = JSON.parse(storage.getItem(draftGoneKey(accountId)) || '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch { return {} }
}
const writeGone = (accountId: string, gone: Record<string, number>) => {
  const now = Date.now()
  const kept = Object.fromEntries(Object.entries(gone).filter(([, at]) => now - at < GONE_KEEP_MS))
  try { storage.setItem(draftGoneKey(accountId), JSON.stringify(kept)) } catch { /* storage full: the next pull retries */ }
}
const sendDelete = (accountId: string, id: string) =>
  publishJobsApi.deleteDraft(id).then(
    () => { const g = readGone(accountId); delete g[id]; writeGone(accountId, g) },
    () => { /* kept in the log; pull() tries again */ },
  )

export const draftsStore = {
  list: (accountId: string) => read(accountId),
  get: (accountId: string, id: string) => read(accountId).find(d => d.id === id) ?? null,
  save(accountId: string, draft: Draft) {
    const gone = readGone(accountId)
    if (gone[draft.id]) { delete gone[draft.id]; writeGone(accountId, gone) }   // saved again (e.g. Undo) → no longer deleted
    write(accountId, upsertDraft(read(accountId), draft))
    /* Fire-and-forget; the server stores opaque JSON and never reads local paths. */
    /* Drafts made before ids became UUIDs ("mxx2zph0-3hwb8lzm") stay on this device: the server would answer 400. */
    if (isUuid(draft.id)) publishJobsApi.putDraft(draft.id, { kind: draft.kind, data: { ...draft.data, step: draft.step } }).catch(() => {})
  },
  remove(accountId: string, id: string) {
    write(accountId, removeDraft(read(accountId), id))
    if (!isUuid(id)) return
    writeGone(accountId, { ...readGone(accountId), [id]: Date.now() })
    void sendDelete(accountId, id)
  },
  clearAccount(accountId: string) { write(accountId, []) },
  /**
   * Bring drafts made on ANOTHER device here (GET /api/v1/drafts), newest edit wins. A draft that only exists on the
   * server has file paths from the other phone, so its pictures are marked missing here until the author re-adds them —
   * the text, layout and choices all come across. Throttled; a server without drafts is simply nothing to do.
   */
  async pull(accountId: string, opts: { force?: boolean } = {}): Promise<number> {
    const now = Date.now()
    if (!opts.force && now - (lastPull.get(accountId) ?? 0) < PULL_EVERY_MS) return 0
    lastPull.set(accountId, now)
    const pending = Object.keys(readGone(accountId))
    if (pending.length) await Promise.all(pending.map(id => sendDelete(accountId, id)))
    let body: unknown
    try { body = await publishJobsApi.listDrafts({ limit: 50 }) } catch { return 0 }
    const merged = mergeServerDrafts(read(accountId), serverDraftsOf(body), accountId, new Set(Object.keys(readGone(accountId))))
    if (!merged.changed) return 0
    let next = merged.drafts
    for (const id of merged.fromServer) {
      const d = next.find(x => x.id === id)
      if (!d) continue
      const exists = new Map<string, boolean>()
      for (const it of d.data.items) {
        if (!it.uri.startsWith('file:') && !it.uri.startsWith('content:')) { exists.set(it.uri, true); continue }
        const info = await getInfoAsync(it.uri).catch(() => null)
        exists.set(it.uri, !!info?.exists)
      }
      next = upsertDraft(next, markMissing(d, uri => exists.get(uri) ?? true))
    }
    write(accountId, next)
    return merged.fromServer.length
  },
  subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } },
  /** Check the files of a draft still exist and mark the ones that vanished. */
  async verify(accountId: string, id: string): Promise<Draft | null> {
    const d = read(accountId).find(x => x.id === id)
    if (!d) return null
    const exists = new Map<string, boolean>()
    for (const it of d.data.items) {
      if (!it.uri.startsWith('file:') && !it.uri.startsWith('content:')) { exists.set(it.uri, true); continue }
      const info = await getInfoAsync(it.uri).catch(() => null)
      exists.set(it.uri, !!info?.exists)
    }
    const next = markMissing(d, uri => exists.get(uri) ?? true)
    if (next !== d) write(accountId, upsertDraft(read(accountId), next))
    return next
  },
}
