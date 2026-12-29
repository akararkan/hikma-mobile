/* =========================================================
   Media use cases — dependency-injected, React-free.

   The gateway is the first argument, so the same code runs
   against the HTTP driver, the in-memory mock or a test double.

   · precheckUpload     the size/type courtesy check done BEFORE
                        reading a file (the server stays the authority);
   · uploadAndAttach    upload -> READY -> hand the asset to an
                        injected `attach` step, with ONE overall
                        progress fraction across many files, abort
                        support, and cleanup of an orphan when the
                        attach step fails;
   · classifyUploadError  what a failed upload MEANS to the UI;
   · appealRestriction  validated one-shot appeal of a restricted file.
   ========================================================= */
import { ApiError } from '@/shared/api/http.js'
import type {
  MediaAsset, MediaGateway, MediaModerationStatus, MediaUploadOptions, MediaUploadType, UploadFile,
} from '../types'

/** Mirrors the server's caps (MediaProperties.Limits). */
export const MEDIA_SIZE_LIMITS: Record<string, number> = {
  IMAGE: 26_214_400, AUDIO: 26_214_400, VIDEO: 31_457_280, FILM: 31_457_280, VIDEO_CLIP: 31_457_280,
}
const VIDEO_TYPES = new Set(['VIDEO', 'FILM', 'VIDEO_CLIP'])
const mb = (n: number) => Math.round(n / 1024 / 1024)

export interface Precheck { ok: boolean; code?: 'VIDEO_TOO_LARGE' | 'MEDIA_TOO_LARGE' | 'EMPTY_FILE'; message?: string }

/** Refuse an impossible upload without reading the file. */
export function precheckUpload(file: Pick<UploadFile, 'fileSize' | 'size'>, type: MediaUploadType | string = 'IMAGE'): Precheck {
  const size = file.fileSize ?? file.size
  if (size === 0) return { ok: false, code: 'EMPTY_FILE', message: 'That file is empty.' }
  const cap = MEDIA_SIZE_LIMITS[String(type)]
  if (cap && typeof size === 'number' && size > cap) {
    return VIDEO_TYPES.has(String(type))
      ? { ok: false, code: 'VIDEO_TOO_LARGE', message: `Video is too large. The maximum size is ${mb(cap)} MB.` }
      : { ok: false, code: 'MEDIA_TOO_LARGE', message: `That file is too large — the limit is ${mb(cap)} MB.` }
  }
  return { ok: true }
}

export type UploadFailure = 'too_large' | 'moderation' | 'processing' | 'validation' | 'timeout' | 'aborted' | 'offline' | 'other'

/** Classify a failed upload (an ApiError from the intent, or the pipeline's own Error with `.status`). */
export function classifyUploadError(e: any): UploadFailure {
  if (!e) return 'other'
  if (e.name === 'AbortError') return 'aborted'
  const code = String(e.code || '')
  if (code === 'VIDEO_TOO_LARGE' || code === 'MEDIA_TOO_LARGE' || e.status === 413) return 'too_large'
  const status = typeof e.status === 'string' ? e.status : ''
  if (status === 'FAILED_MODERATION') return 'moderation'
  if (status === 'FAILED_PROCESSING') return 'processing'
  if (status === 'FAILED_VALIDATION') return 'validation'
  if (status === 'TIMEOUT' || /^(PENDING_UPLOAD|UPLOADED|PROCESSING)$/.test(status)) return 'timeout'
  if (e instanceof ApiError && e.status === 0) return 'offline'
  return 'other'
}

export interface UploadAndAttachOptions<R> extends Omit<MediaUploadOptions, 'onProgress'> {
  /** Overall progress 0..1 across ALL files (each file weighs equally). */
  onProgress?: (overall: number) => void
  /** Called as each file starts: index, total. */
  onFileStart?: (index: number, total: number, file: UploadFile) => void
  /** Keep going after a failed file instead of stopping (default: stop). */
  continueOnError?: boolean
  /** Attach a READY asset to its owner (post, profile photo …). Throwing here removes the orphaned asset. */
  attach: (asset: MediaAsset, index: number) => Promise<R>
}

export interface UploadAndAttachResult<R> {
  attached: { index: number; asset: MediaAsset; result: R }[]
  failed: { index: number; file: UploadFile; error: unknown; kind: UploadFailure }[]
}

/** Upload files one by one (bytes -> complete -> poll until READY), then attach each. */
export async function uploadAndAttach<R>(
  gw: MediaGateway, files: readonly UploadFile[], opts: UploadAndAttachOptions<R>,
): Promise<UploadAndAttachResult<R>> {
  const { attach, onProgress, onFileStart, continueOnError = false, ...upload } = opts
  const out: UploadAndAttachResult<R> = { attached: [], failed: [] }
  const total = files.length || 1

  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    onFileStart?.(i, files.length, file)
    const pre = precheckUpload(file, upload.type)
    let asset: MediaAsset | null = null
    try {
      if (!pre.ok) throw Object.assign(new Error(pre.message), { code: pre.code })
      asset = await gw.upload(file, { ...upload, onProgress: f => onProgress?.((i + Math.max(0, Math.min(1, f))) / total) })
      const result = await attach(asset, i)
      out.attached.push({ index: i, asset, result })
      onProgress?.((i + 1) / total)
    } catch (error) {
      /* The bytes landed but the owner never got them — do not leave an orphan. */
      if (asset) gw.remove(asset.mediaId).catch(() => {})
      const kind = classifyUploadError(error)
      out.failed.push({ index: i, file, error, kind })
      if (kind === 'aborted' || !continueOnError) break
    }
  }
  return out
}

/** Appeal a restricted file: validates the text, then files the (single) appeal. */
export async function appealRestriction(gw: MediaGateway, assetId: string, text: string, limits = { min: 5, max: 1000 }): Promise<MediaModerationStatus> {
  const clean = text.trim()
  if (clean.length < limits.min) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'Please write a few words.', { fieldErrors: [{ field: 'text', message: 'Please write a few words.' }] })
  }
  return gw.appeal(assetId, clean.slice(0, limits.max))
}
