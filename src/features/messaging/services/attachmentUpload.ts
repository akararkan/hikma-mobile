/* =========================================================
   One attachment, end to end:

     declare (server validates membership/type/size/quota)
       → chunked, RESUMABLE bytes (survives a dropped connection)
       → complete (server stores, scans, normalizes)
       → wait for READY | FAILED | BLOCKED

   Receivers never see a file before READY, so the sender's bubble
   says "Sending…" until this resolves. The wait uses the SSE push
   (`attachment.ready` / `attachment.updated`, fed in through
   `attachmentBus`) AND a slow poll — either one finishing the job
   is enough, so a flaky stream cannot strand an upload.
   ========================================================= */
import { api } from '@/shared/api'
import { uploadSessionChunks } from '@/features/media'
import { sizeOf, toUploadFile } from '@/shared/platform/files.js'
import { kindOfFile } from '../lib/chatLimits'
import type { AttachmentKind, AttachmentView } from '../types/chatPlus'

type Listener = (v: AttachmentView) => void
const listeners = new Map<string, Set<Listener>>()

/** Fed by the chat stream subscriber (see useAttachmentEvents). */
export const attachmentBus = {
  emit(view: AttachmentView | null | undefined) {
    if (!view?.id) return
    listeners.get(String(view.id))?.forEach(fn => fn(view))
  },
  on(id: string, fn: Listener) {
    const key = String(id)
    if (!listeners.has(key)) listeners.set(key, new Set())
    listeners.get(key)!.add(fn)
    return () => { listeners.get(key)?.delete(fn); if (!listeners.get(key)?.size) listeners.delete(key) }
  },
}

const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' })

/** The server could not take this path at all (flag off, or an older backend): the caller falls back to the legacy upload. */
export function isAttachmentApiMissing(e: any): boolean {
  const code = e?.code || e?.errorCode || e?.body?.errorCode
  return e?.status === 404 || code === 'CHAT_FEATURE_DISABLED'
}

/** Thrown when the server ends up FAILED/BLOCKED — carries the code the UI maps to words. */
export class AttachmentRejected extends Error {
  code: string
  state: 'FAILED' | 'BLOCKED'
  view: AttachmentView
  constructor(view: AttachmentView) {
    super(view.failCode || view.state)
    this.name = 'AttachmentRejected'
    this.code = view.failCode || (view.state === 'BLOCKED' ? 'FILE_TYPE_BLOCKED' : 'PROCESSING_FAILED')
    this.state = view.state as 'FAILED' | 'BLOCKED'
    this.view = view
  }
}

/** Plain-English reason for an attachment that did not make it. */
export function rejectionText(e: { code?: string; state?: string } | null | undefined): string {
  switch (e?.code) {
    case 'FILE_INFECTED': return 'This file can’t be sent.'
    case 'FILE_TYPE_BLOCKED': case 'FILE_EXECUTABLE': case 'FILE_TYPE_UNSUPPORTED': return 'This file type can’t be sent.'
    case 'FILE_CONTENT_MISMATCH': return 'This file can’t be sent — its contents don’t match its type.'
    case 'FILE_EMPTY': return 'This file is empty.'
    case 'VOICE_TOO_SHORT': return 'Hold the button longer to record.'
    case 'VOICE_TOO_LONG': return 'The recording is too long.'
    case 'SCAN_UNAVAILABLE': return 'The file couldn’t be checked right now. Try again in a moment.'
    case 'PROCESSING_TIMEOUT': return 'This took too long. Try again.'
    default: return e?.state === 'BLOCKED' ? 'This file can’t be sent.' : 'The upload didn’t finish. Try again.'
  }
}

export interface UploadOptions {
  conversationId: string
  /** The recorder passes true: a voice note is never inferred from a mime. */
  voice?: boolean
  durationMs?: number | null
  onProgress?: (fraction: number) => void
  /** Phase changes for the bubble: 'uploading' (bytes) → 'processing' (server). */
  onPhase?: (phase: 'uploading' | 'processing', attachmentId: string) => void
  signal?: AbortSignal
  /** How long to wait for the server to finish scanning/normalizing. */
  waitMs?: number
}

export async function uploadAttachment(asset: any, opts: UploadOptions): Promise<AttachmentView> {
  const file = toUploadFile(asset, 'file')
  const sizeBytes = Number(await sizeOf(asset)) || 0
  const mime = String(file.type || asset?.mimeType || 'application/octet-stream')
  const name = String(file.name || asset?.name || asset?.fileName || 'file')
  const kind: AttachmentKind = kindOfFile(mime, name, !!opts.voice)

  let ticket
  try {
    ticket = await api.chatPlus.attachments.declare({
      conversationId: opts.conversationId, kind, fileName: name, mime, sizeBytes, durationMs: opts.durationMs ?? null,
    })
  } catch (e: any) {
    /* Distinguishes "the server has no such API" (fall back) from a later 404 on a real attachment. */
    if (e && typeof e === 'object') e.atDeclare = true
    throw e
  }
  opts.onPhase?.('uploading', ticket.attachmentId)

  try {
    await uploadSessionChunks(asset, ticket, { onProgress: opts.onProgress, signal: opts.signal })
    opts.onPhase?.('processing', ticket.attachmentId)
    let view = await api.chatPlus.attachments.complete(ticket.attachmentId)
    view = await waitSettled(view, opts.signal, opts.waitMs ?? 180_000)
    if (view.state === 'READY') return view
    throw new AttachmentRejected(view)
  } catch (e: any) {
    /* A cancel (or a failure before the server owns the file) discards the half-made attachment — nothing
       half-processed is ever left behind to be sent by mistake. */
    if (e?.name === 'AbortError' || !(e instanceof AttachmentRejected)) {
      void api.chatPlus.attachments.cancel(ticket.attachmentId).catch(() => {})
    }
    throw e
  }
}

/** Wait for READY/FAILED/BLOCKED — SSE push OR slow poll, whichever lands first. */
function waitSettled(first: AttachmentView, signal: AbortSignal | undefined, waitMs: number): Promise<AttachmentView> {
  const settled = (v: AttachmentView) => v.state === 'READY' || v.state === 'FAILED' || v.state === 'BLOCKED' || v.state === 'DELETED'
  if (settled(first)) return Promise.resolve(first)
  return new Promise((resolve, reject) => {
    let done = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = (fn: () => void) => {
      if (done) return
      done = true
      off(); if (timer) clearTimeout(timer); if (deadline) clearTimeout(deadline)
      signal?.removeEventListener('abort', onAbort)
      fn()
    }
    const off = attachmentBus.on(first.id, v => { if (settled(v)) finish(() => resolve(v)) })
    const onAbort = () => finish(() => reject(abortError()))
    signal?.addEventListener('abort', onAbort)
    const deadline = setTimeout(() => finish(() => reject(Object.assign(new Error('Timed out waiting for the file to be processed'), { code: 'PROCESSING_TIMEOUT' }))), waitMs)

    let delay = 1500
    const poll = async () => {
      if (done) return
      try {
        const v = await api.chatPlus.attachments.get(first.id)
        if (settled(v)) { finish(() => resolve(v)); return }
      } catch { /* transient — keep polling until the deadline */ }
      delay = Math.min(delay * 1.4, 4000)
      timer = setTimeout(poll, delay)
    }
    timer = setTimeout(poll, delay)
  })
}
