/* =========================================================
   In-memory media adapter (previews + tests).

   Simulates the whole upload pipeline in memory:

     uploadIntent  -> PENDING_UPLOAD (or READY at once when the
                      sha256 matches a stored asset: dedup)
     complete      -> UPLOADED
     status        -> each read advances the asset one step:
                      UPLOADED -> PROCESSING -> READY
     remove        -> hard delete (a second call is 404)

   Deterministic failure hooks for tests: an intent whose sha256
   starts with `fail-processing` ends FAILED_PROCESSING, one that
   starts with `fail-moderation` ends FAILED_MODERATION (and its
   moderation status is REJECTED, appealable once).

   `upload()` runs the same pipeline as the HTTP driver — size
   cap, optional hash, intent, "PUT" with progress, complete,
   poll — but with no timers, so tests resolve immediately.
   No network, no React, no src/mocks.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import type {
  MediaAsset, MediaGateway, MediaModerationStatus, UploadFile, UploadIntent, VideoAsset,
} from '../types'

const BASE = Date.parse('2026-06-01T12:00:00.000Z')
const delay = <T>(v: T): Promise<T> => Promise.resolve(v)

/** Mirrors MediaProperties.Limits (the server stays the authority). */
const LIMITS: Record<string, number> = {
  IMAGE: 26_214_400, AUDIO: 26_214_400, VIDEO: 31_457_280, FILM: 31_457_280, VIDEO_CLIP: 31_457_280,
}
const VIDEO_TYPES = new Set(['VIDEO', 'FILM', 'VIDEO_CLIP'])
const MIME_PREFIX: Record<string, string> = { IMAGE: 'image/', AUDIO: 'audio/', VIDEO: 'video/', FILM: 'video/', VIDEO_CLIP: 'video/' }
const FAILED = new Set(['FAILED_VALIDATION', 'FAILED_MODERATION', 'FAILED_PROCESSING'])
const APPEAL_MIN = 5

interface Entry {
  asset: MediaAsset
  sha256: string | null
  mime: string
  fail?: 'FAILED_PROCESSING' | 'FAILED_MODERATION'
  appealed: boolean
}

/** Stable pseudo-hash (not cryptographic) shaped like 64 hex chars. */
function fakeSha(seed: string): string {
  let out = ''
  for (let round = 0; out.length < 64; round++) {
    let h = 2166136261 ^ round
    for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) }
    out += (h >>> 0).toString(16).padStart(8, '0')
  }
  return out.slice(0, 64)
}

export function createMediaMock(): MediaGateway {
  const store = new Map<string, Entry>()
  let seq = 0
  const nextId = () => `media-${String(++seq).padStart(4, '0')}`
  const get = (id: string) => {
    const e = store.get(id)
    if (!e) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'That file no longer exists.', null)
    return e
  }
  const abort = () => Object.assign(new Error('Aborted'), { name: 'AbortError' })

  const gw: MediaGateway = {
    async uploadIntent({ mime, sizeBytes, sha256, type = 'IMAGE' }, tier) {
      void tier
      const t = String(type)
      const cap = LIMITS[t]
      if (!cap) throw new ApiError(400, 'MEDIA_TYPE_INVALID', `Unknown media type "${t}".`, null)
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) throw new ApiError(400, 'VALIDATION_FAILED', 'The file is empty.', { fieldErrors: [{ field: 'sizeBytes', message: 'The file is empty.' }] })
      if (sizeBytes > cap) {
        const video = VIDEO_TYPES.has(t)
        throw new ApiError(413, video ? 'VIDEO_TOO_LARGE' : 'MEDIA_TOO_LARGE', `That file is too large — the limit is ${Math.round(cap / 1024 / 1024)} MB.`, { details: { maxBytes: cap, receivedBytes: sizeBytes } })
      }
      if (!String(mime || '').toLowerCase().startsWith(MIME_PREFIX[t])) {
        throw new ApiError(415, 'MEDIA_UNSUPPORTED_TYPE', `A ${t.toLowerCase()} upload must be ${MIME_PREFIX[t]}*.`, null)
      }
      if (sha256) {
        for (const [id, e] of store) {
          if (e.sha256 === sha256 && e.asset.status === 'READY') {
            return delay<UploadIntent>({ mediaId: id, presignedPutUrl: null, deduped: true, status: 'READY' })
          }
        }
      }
      const id = nextId()
      const fail = sha256?.startsWith('fail-processing') ? 'FAILED_PROCESSING' : sha256?.startsWith('fail-moderation') ? 'FAILED_MODERATION' : undefined
      store.set(id, {
        asset: { mediaId: id, type: t, status: 'PENDING_UPLOAD', width: t === 'AUDIO' ? null : 1080, height: t === 'AUDIO' ? null : 1080, durationMs: VIDEO_TYPES.has(t) || t === 'AUDIO' ? 12_000 : null, blurhash: null, storedBytes: sizeBytes, errorMessage: null, renditions: [] },
        sha256: sha256 ?? null, mime, fail, appealed: false,
      })
      return delay<UploadIntent>({ mediaId: id, presignedPutUrl: `mock://storage/${id}`, deduped: false, status: 'PENDING_UPLOAD' })
    },
    async complete(id) {
      const e = get(id)
      if (e.asset.status !== 'PENDING_UPLOAD') throw new ApiError(409, 'MEDIA_STATE_CONFLICT', `A ${e.asset.status} asset cannot be completed.`, null)
      e.asset = { ...e.asset, status: 'UPLOADED' }
      return delay(null)
    },
    async status(id) {
      const e = get(id)
      /* One step per read, like a worker making progress between polls. */
      if (e.asset.status === 'UPLOADED') e.asset = { ...e.asset, status: 'PROCESSING' }
      else if (e.asset.status === 'PROCESSING') {
        e.asset = e.fail
          ? { ...e.asset, status: e.fail, errorMessage: e.fail === 'FAILED_MODERATION' ? 'This file cannot be published.' : 'Processing failed.' }
          : { ...e.asset, status: 'READY', blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4', renditions: [{ name: 'original' }, { name: 'display' }] }
      }
      return delay({ ...e.asset })
    },
    async moderation(id) {
      const e = get(id)
      const s = e.asset.status
      const status: MediaModerationStatus['status'] = s === 'READY' ? 'APPROVED' : s === 'FAILED_MODERATION' ? 'REJECTED' : s === 'FAILED_PROCESSING' ? 'SCAN_FAILED' : 'PENDING_SCAN'
      const rejected = status === 'REJECTED'
      return delay({
        id, status, public: status === 'APPROVED',
        ...(rejected ? { reason: 'Restricted by automated review.' } : {}),
        appeal: { status: e.appealed ? 'OPEN' : 'NONE', canAppeal: rejected && !e.appealed, ...(rejected ? { deadline: new Date(BASE + 14 * 86_400_000).toISOString() } : {}) },
        updatedAt: new Date(BASE).toISOString(),
      })
    },
    async appeal(id, text) {
      const e = get(id)
      if (e.asset.status !== 'FAILED_MODERATION') throw new ApiError(409, 'APPEAL_NOT_ALLOWED', 'Only a restricted file can be appealed.', null)
      if (e.appealed) throw new ApiError(409, 'APPEAL_ALREADY_FILED', 'You have already appealed this decision.', null)
      if (String(text || '').trim().length < APPEAL_MIN) throw new ApiError(400, 'VALIDATION_FAILED', `Please write at least ${APPEAL_MIN} characters.`, { fieldErrors: [{ field: 'text', message: `Please write at least ${APPEAL_MIN} characters.` }] })
      e.appealed = true
      return gw.moderation(id)
    },
    async remove(id) { get(id); store.delete(id); return delay(null) },

    async videoLimits(useCase = 'post') { return delay({ useCase, maxUploadBytes: LIMITS.VIDEO }) },
    async videoStatus(id) {
      const e = get(id)
      const a = await gw.status(id)
      const video: VideoAsset = { ...a, status: a.status === 'FAILED_VALIDATION' ? 'REJECTED' : FAILED.has(a.status) ? 'FAILED' : a.status, progress: a.status === 'READY' ? 1 : a.status === 'PROCESSING' ? 0.5 : 0, etaSeconds: a.status === 'READY' ? 0 : 6 }
      void e
      return video
    },

    async sha256Of(asset: UploadFile) {
      const key = asset?.uri
      return delay(key ? ((asset as any).sha256 ?? fakeSha(String(key))) : null)
    },

    async upload(file, { type = 'IMAGE', tier, onProgress, signal, maxPolls = 150 } = {}) {
      const sizeBytes = file.fileSize ?? file.size ?? 0
      const mime = file.type || file.mimeType || 'application/octet-stream'
      const cap = LIMITS[String(type)]
      if (cap && sizeBytes > cap) {
        const isVideo = VIDEO_TYPES.has(String(type))
        throw Object.assign(new Error(isVideo ? `Video is too large. The maximum size is ${Math.round(cap / 1024 / 1024)} MB.` : `That file is too large — the limit is ${Math.round(cap / 1024 / 1024)} MB.`), {
          code: isVideo ? 'VIDEO_TOO_LARGE' : 'MEDIA_TOO_LARGE', details: { maxBytes: cap, receivedBytes: sizeBytes },
        })
      }
      const sha256 = await gw.sha256Of(file)
      const intent = await gw.uploadIntent({ mime, sizeBytes, sha256, type }, tier)
      if (!intent.deduped) {
        for (const f of [0.25, 0.5, 0.75, 1]) {
          if (signal?.aborted) throw abort()
          onProgress?.(f)
        }
        await gw.complete(intent.mediaId)
      } else onProgress?.(1)

      let last: MediaAsset | null = null
      for (let i = 0; i < maxPolls; i++) {
        if (signal?.aborted) throw abort()
        last = await gw.status(intent.mediaId)
        if (last.status === 'READY') return last
        if (FAILED.has(String(last.status))) throw Object.assign(new Error(last.errorMessage || `Upload failed (${last.status})`), { status: last.status })
      }
      throw Object.assign(new Error('Timed out waiting for media processing'), { status: last?.status || 'TIMEOUT' })
    },
  }
  return gw
}

export function createMockGateways(): Partial<Gateways> {
  return { media: createMediaMock() }
}

