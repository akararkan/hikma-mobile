/* =========================================================
   Attachment drafts — the picks that were not sent yet.

   Closing the preview strip without sending (or the app being
   killed while it is open) no longer throws the selection away:
   one draft per conversation keeps the picked files (their
   cache-directory paths and the metadata the limits need), their
   order, the shared caption and the "sending…" activity. On the
   next open of the chat the files are verified — the OS may have
   cleared the cache — and the survivors are offered back. Sending
   or discarding clears it.

   Persisted in MMKV (synchronous), like voice drafts.
   ========================================================= */
import * as FileSystem from '@/shared/device/file-system-legacy'
import { storage } from '@/shared/storage/storage.js'

export interface AttachmentDraftAsset {
  uri: string
  name?: string
  fileName?: string
  mimeType?: string
  type?: string
  fileSize?: number
  size?: number
  width?: number
  height?: number
  duration?: number
}

export interface AttachmentDraft {
  conversationId: string
  assets: AttachmentDraftAsset[]
  caption: string
  activity: string
  savedAt: number
}

const KEY = (convId: string) => `ika_attach_draft_${convId}`
/** A week-old selection is not a draft any more, it is litter. */
export const ATTACH_DRAFT_TTL_MS = 7 * 24 * 3600_000
const MAX_ASSETS = 10

/** Only the fields the preview, the limits and the uploader read — never the picker's whole object. */
export function slimAsset(a: any): AttachmentDraftAsset | null {
  if (!a || typeof a.uri !== 'string' || !a.uri) return null
  const pick = <T,>(v: T) => (v === undefined || v === null ? undefined : v)
  return {
    uri: a.uri,
    name: pick(a.name), fileName: pick(a.fileName),
    mimeType: pick(a.mimeType), type: typeof a.type === 'string' ? a.type : undefined,
    fileSize: pick(a.fileSize), size: pick(a.size),
    width: pick(a.width), height: pick(a.height), duration: pick(a.duration),
  }
}

export function saveAttachmentDraft(convId: string, assets: any[], caption: string, activity: string): void {
  const slim = (assets || []).map(slimAsset).filter((a): a is AttachmentDraftAsset => !!a).slice(0, MAX_ASSETS)
  if (!slim.length) { clearAttachmentDraft(convId); return }
  const d: AttachmentDraft = { conversationId: convId, assets: slim, caption: String(caption || ''), activity, savedAt: Date.now() }
  try { storage.setItem(KEY(convId), JSON.stringify(d)) } catch { /* storage full: the picks are simply not offered next time */ }
}

export function clearAttachmentDraft(convId: string): void {
  try { storage.removeItem(KEY(convId)) } catch { /* nothing stored */ }
}

/** Synchronous read without verifying the files (used right after the sheet closes in this session). */
export function peekAttachmentDraft(convId: string): AttachmentDraft | null {
  try {
    const raw = storage.getItem(KEY(convId))
    if (!raw) return null
    const d = JSON.parse(raw) as AttachmentDraft
    if (!d?.assets?.length) return null
    if (Date.now() - (d.savedAt || 0) > ATTACH_DRAFT_TTL_MS) { clearAttachmentDraft(convId); return null }
    return d
  } catch { return null }
}

/** The saved draft with only the files that still exist; null (and cleared) when none survive. */
export async function loadAttachmentDraft(convId: string): Promise<AttachmentDraft | null> {
  const d = peekAttachmentDraft(convId)
  if (!d) return null
  try {
    const alive: AttachmentDraftAsset[] = []
    for (const a of d.assets) {
      try { if ((await FileSystem.getInfoAsync(a.uri)).exists) alive.push(a) } catch { /* unreadable → gone */ }
    }
    if (!alive.length) { clearAttachmentDraft(convId); return null }
    if (alive.length !== d.assets.length) saveAttachmentDraft(convId, alive, d.caption, d.activity)
    return { ...d, assets: alive }
  } catch { return null }
}
