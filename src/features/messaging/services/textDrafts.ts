/* =========================================================
   Text drafts across devices (backend CHAT_MEDIA_LOCATION.md
   §15.6).

   The server keeps one draft per (conversation, user) and now
   lists them all (GET /api/v1/chat/drafts). This device keeps
   its own copy too, written the moment the text changes, so a
   draft typed offline (or in the debounce window before the
   server save) is not lost — and the inbox can show "Draft: …"
   without opening every chat.

   Merge rule: newest `updatedAt` wins. A local draft newer than
   the server's is pushed up; a newer server draft replaces the
   local one. An empty body means "no draft".
   ========================================================= */
import { api } from '@/shared/api'
import { storage } from '@/shared/storage/storage.js'
import { on, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents.js'

import { ms, newerDraft, type TextDraft } from '@/features/messaging/lib/draftMerge'

export { newerDraft, type TextDraft } from '@/features/messaging/lib/draftMerge'

const KEY = 'ika_text_drafts_v1'
const SYNC_KEY = 'ika_text_drafts_synced_at'
const MAX = 200

let cache: Record<string, TextDraft> | null = null
let version = 0
const listeners = new Set<() => void>()

function read(): Record<string, TextDraft> {
  if (cache) return cache
  try { cache = JSON.parse(storage.getItem(KEY) || '{}') || {} } catch { cache = {} }
  return cache!
}

function write(next: Record<string, TextDraft>) {
  /* Bounded: keep the newest MAX drafts. */
  const ids = Object.keys(next)
  if (ids.length > MAX) {
    ids.sort((a, b) => (next[b].updatedAt || 0) - (next[a].updatedAt || 0))
    for (const id of ids.slice(MAX)) delete next[id]
  }
  cache = next
  try { storage.setItem(KEY, JSON.stringify(next)) } catch { /* storage full — the server copy remains */ }
  version++
  listeners.forEach(fn => fn())
}

/* Sign-out / another account: the stored drafts were just removed — forget the copy in memory too, or the next
   keystroke would write the previous account's drafts back. */
on(PRIVATE_DATA_CLEARED, () => { cache = null; version++; listeners.forEach(fn => fn()) })

export const subscribeDrafts = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const draftsVersion = () => version

export function getTextDraft(convId: string): TextDraft | null {
  const d = read()[String(convId)]
  return d && d.body.trim() ? d : null
}

/** Called on every keystroke (cheap, synchronous). An empty body clears the draft. */
export function setTextDraft(convId: string, body: string, replyToId?: string | null) {
  const all = { ...read() }
  if (!body.trim()) {
    if (!all[String(convId)]) return
    delete all[String(convId)]
  } else {
    all[String(convId)] = { body, updatedAt: Date.now(), replyToId: replyToId ?? null }
  }
  write(all)
}

export function clearTextDraft(convId: string) { setTextDraft(convId, '') }

let syncing: Promise<void> | null = null

/**
 * Merge the server's list into this device (newest wins) and push up local drafts the server does not have or has
 * older. Single-flight; never throws.
 */
export function syncDrafts(): Promise<void> {
  if (syncing) return syncing
  syncing = (async () => {
    try {
      const rows: any[] = await api.chatPlus.extras.drafts(100)
      const all = { ...read() }
      const seen = new Set<string>()
      let changed = false
      for (const r of rows || []) {
        const id = String(r?.conversationId || '')
        if (!id) continue
        seen.add(id)
        const local = all[id] || null
        const pick = newerDraft(local, { body: r.body, updatedAt: r.updatedAt })
        if (pick?.source === 'server' && (!local || local.body !== pick.body)) {
          all[id] = { body: pick.body, updatedAt: ms(r.updatedAt) || Date.now(), replyToId: r.replyToId ?? null }
          changed = true
        } else if (pick?.source === 'local' && local) {
          void api.chat.drafts.save(id, { body: local.body, replyToId: local.replyToId ?? undefined }).catch(() => {})
        }
      }
      /* Local drafts the server does not list: one typed since the last sync (offline, or inside the save debounce)
         is pushed up; an OLDER one means the draft was sent or discarded on another device — drop it here too,
         or this device would resurrect it. */
      const lastSync = Number(storage.getItem(SYNC_KEY) || 0)
      for (const [id, d] of Object.entries(all)) {
        if (seen.has(id) || !d.body.trim()) continue
        if (d.updatedAt > lastSync) void api.chat.drafts.save(id, { body: d.body, replyToId: d.replyToId ?? undefined }).catch(() => {})
        else { delete all[id]; changed = true }
      }
      if (changed) write(all)
      try { storage.setItem(SYNC_KEY, String(Date.now())) } catch { /* ignore */ }
    } catch { /* offline or older server — local drafts stand */ }
    finally { syncing = null }
  })()
  return syncing
}
