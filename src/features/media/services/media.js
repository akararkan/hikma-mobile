/* =========================================================
   Media pipeline — /api/v1/media (settings module §20)
   upload-intent → client PUTs bytes STRAIGHT to storage →
   complete → poll status until READY / FAILED_*.

   Wire truths:
   - `X-Media-Tier` header carries the user's tier; any garbage
     resolves to HIGH server-side, so we just pass it through.
   - sha256 is optional but enables dedup: a hit answers with
     presignedPutUrl:null + status READY — nothing to upload.
   - The presigned PUT binds the Content-Type to the intent's
     mime, and it is a FOREIGN origin: never send the app's
     Authorization header there (hence the bare XHR below).
   - complete/delete answer 202 with empty bodies.
   ---------------------------------------------------------
   RN PORT — the pipeline logic is unchanged. Two primitives moved
   to ../platform/files.js because they were the only web-shaped
   things in here:

     sha256Of  crypto.subtle + file.arrayBuffer()  → expo-crypto
     putBytes  XHR .send(File)                     → expo-file-system

   "A file" is no longer a `File`/`Blob` but whatever the picker
   handed back — `{ uri, name, type, fileSize }`. Normalise a picker
   asset with `toUploadFile()` from ../platform/files.js before
   passing it here. `size`/`type` are read through the two helpers
   below so both shapes work.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { sha256Of as hashFile, sizeOf, putBytes } from '@/shared/platform/files.js'

export const MEDIA_STATUS_FAILED = new Set(['FAILED_VALIDATION', 'FAILED_MODERATION', 'FAILED_PROCESSING'])

/** The server's own caps (MediaProperties.Limits), mirrored so the client can
 *  refuse an impossible upload BEFORE reading half a gigabyte into a tab.
 *  The server stays the authority — this is a courtesy, not a contract. */
export const MEDIA_LIMITS = {
  IMAGE: 26_214_400,        // 25 MB
  AUDIO: 26_214_400,
  /* Video: 30 MiB = 31,457,280 bytes (nibras.video.limits.max-upload-bytes). A file of exactly this size is
     accepted; one byte more is refused with 413 VIDEO_TOO_LARGE. Applies to NEW uploads only. Mirrors
     VIDEO_MAX_BYTES in lib/videoLimit.ts — the server stays the authority (GET /media/videos/limits). */
  VIDEO: 31_457_280,
  FILM: 31_457_280,
  VIDEO_CLIP: 31_457_280,
}

/** Header the first-party client sends on a multipart upload that contains a video: lets the server refuse an oversize
 *  body from `Content-Length` alone, before reading it (413 VIDEO_TOO_LARGE). */
export const UPLOAD_KIND_VIDEO_HEADERS = { 'X-Upload-Kind': 'video' }

/** Above this we skip the SHA-256 entirely: the digest needs the whole file in
 *  an ArrayBuffer, and dedup is an optimisation, not a requirement. */
const HASH_MAX_BYTES = 64 * 1024 * 1024

/* ---- server capabilities (backend docs/media/MEDIA_CAPABILITIES.md) ----
   Configuration only and cheap: cached for a few minutes, re-read on the next app start. `images.uploadApi` says
   whether THIS user uploads photos through the optimized presigned API (pipeline ACTIVE and inside the rollout). */
const CAPS_TTL_MS = 5 * 60_000
let capsCache = null          // { at, value }
let capsInflight = null

export async function mediaCapabilities({ fresh = false } = {}) {
  if (!fresh && capsCache && Date.now() - capsCache.at < CAPS_TTL_MS) return capsCache.value
  if (capsInflight) return capsInflight
  capsInflight = http.get('/api/v1/media/capabilities', undefined, { quiet: [404, 405] })
    .then(v => { capsCache = { at: Date.now(), value: v || null }; return capsCache.value })
    /* An older server has no such endpoint: remember "nothing" for the TTL so every upload does not ask again. */
    .catch(() => { capsCache = { at: Date.now(), value: null }; return null })
    .finally(() => { capsInflight = null })
  return capsInflight
}

/** Forget the cached capabilities (the optimized upload answered "not here"). */
export function invalidateMediaCapabilities() { capsCache = null }

/** Image pipeline states the API reports (ImageModel.Status): PARTIAL and READY can already be shown. */
const IMAGE_DISPLAYABLE = new Set(['PARTIAL', 'READY'])
const IMAGE_FAILED = new Set(['REJECTED', 'FAILED'])
/** Answers that mean "the optimized API is not available here" — fall back to the legacy upload. */
const NOT_HERE = new Set([404, 405, 501, 503])

export const media = {
  /* ---- primitives ---- */
  uploadIntent({ mime, sizeBytes, sha256, type = 'IMAGE' }, tier) {
    return http.post('/api/v1/media/assets/upload-intent',
      { mime, sizeBytes, sha256: sha256 || undefined, type },
      { headers: tier ? { 'X-Media-Tier': tier } : {} })
  },
  complete(id) { return http.post(`/api/v1/media/assets/${id}/complete`) },     // 202
  status(id) { return http.get(`/api/v1/media/assets/${id}`) },                 // {mediaId,type,status,width,height,durationMs,blurhash,storedBytes,errorMessage,renditions[]}
  /** Moderation state of an asset (owner or moderator only): { id, status, reason, public, appeal:{status,canAppeal,deadline}, updatedAt }.
   *  status = PENDING_SCAN | SCANNING | APPROVED | REVIEW | REJECTED | SCAN_FAILED. Never carries a score. 403 for anyone else. */
  moderation(id) { return http.get(`/api/v1/media/${id}/status`) },
  /** Contest a restriction (owner). One appeal per decision; the server enforces the window. */
  appeal(id, text) { return http.post(`/api/v1/media/${id}/appeal`, { text }) },
  remove(id) { return http.del(`/api/v1/media/assets/${id}`) },                 // 202; hard delete, second call 404

  /* ---- quality-first video pipeline (backend docs/media/VIDEO_COMPRESSION.md) -------------------------------
     Additive. `limits` is the size the client should pre-check against; `videoStatus` adds progress / ETA and the
     renditions of a video (status PENDING_UPLOAD → UPLOADED → VALIDATING → PLANNING → PROCESSING → PARTIAL → READY,
     or REJECTED / FAILED). PARTIAL means "already playable, better renditions still coming". */
  videoLimits(useCase = 'post') { return http.get('/api/v1/media/videos/limits', { query: { useCase } }) },
  videoStatus(id) { return http.get(`/api/v1/media/videos/${id}`) },

  /** SHA-256 hex of the file at `asset.uri`, via expo-crypto. Returns null on
   *  any failure — the hash is optional (it only unlocks the server's dedup
   *  shortcut), exactly as on web where a non-secure context returned null. */
  sha256Of(asset) { return hashFile(asset) },

  /* ---- optimized image upload (backend IMAGE_OPTIMIZATION.md): presigned PUT of the private original ---- */
  imageUploadUrl({ mime, sizeBytes, sha256, surface, fileName }, tier) {
    return http.post('/api/v1/media/images/upload-url',
      { mime, sizeBytes, sha256: sha256 || undefined, surface: surface || undefined, fileName: fileName || undefined },
      { headers: tier ? { 'X-Media-Tier': tier } : {} })
  },
  imageComplete(id) { return http.post(`/api/v1/media/images/${id}/complete`, {}) },   // 202 { id, status }
  imageStatus(id) { return http.get(`/api/v1/media/images/${id}`) },                   // ImageView

  /** The whole pipeline in one call.
   *  upload(file, { type, tier, onProgress, signal }) → final MediaStatusResponse.
   *  onProgress(fraction 0..1) covers the byte transfer only; after that the
   *  poll loop runs until READY or a FAILED_* status (which rejects with an
   *  Error carrying .status = the failed state). */
  /* The @param JSDoc is load-bearing: without it TS's JS inference drops the
     un-defaulted keys (tier/onProgress/signal) from the options type and
     typed callers cannot pass them. */
  /**
   * @param {any} file
   * @param {{ type?: string, tier?: string, onProgress?: (fraction: number) => void,
   *           signal?: AbortSignal, pollMs?: number, maxPolls?: number }} [opts]
   */
  async upload(file, { type = 'IMAGE', tier, onProgress, signal, pollMs = 1200, maxPolls = 150 } = {}) {
    /* RN: `file.size` / `file.type` were `File` properties. A picker asset
       spells them differently per library (fileSize/size, mimeType/type), so
       both are resolved through the shim — `sizeOf` prefers the picker's own
       number and only stats the URI as a fallback, which matters because the
       size check has to happen WITHOUT reading the file. */
    const sizeBytes = await sizeOf(file)
    const mime = file.type || file.mimeType || 'application/octet-stream'

    /* Refuse an oversize file up front. Doing this after sha256Of would mean
       reading the entire 512 MB just to be told MEDIA_TOO_LARGE. */
    const cap = MEDIA_LIMITS[type]
    if (cap && sizeBytes > cap) {
      const isVideo = type === 'VIDEO' || type === 'FILM' || type === 'VIDEO_CLIP'
      const err = new Error(isVideo
        ? `Video is too large. The maximum size is ${Math.round(cap / 1024 / 1024)} MB.`
        : `That file is too large — the limit is ${Math.round(cap / 1024 / 1024)} MB.`)
      err.code = isVideo ? 'VIDEO_TOO_LARGE' : 'MEDIA_TOO_LARGE'
      err.details = { maxBytes: cap, receivedBytes: sizeBytes, i18nKey: isVideo ? 'video.upload.too_large' : undefined }
      throw err
    }
    // Dedup is optional; a huge file skips the digest rather than the upload.
    const sha256 = sizeBytes <= HASH_MAX_BYTES ? await media.sha256Of(file) : null

    /* Photos go through the optimized pipeline when the server says so for this user; any "not here" answer drops
       back to the legacy upload below, so an older or switched-off server never breaks a post. */
    if (type === 'IMAGE') {
      const caps = await mediaCapabilities()
      if (caps?.images?.uploadApi === 'OPTIMIZED') {
        try {
          return await uploadOptimizedImage(file, { mime, sizeBytes, sha256, tier, onProgress, signal, pollMs, maxPolls })
        } catch (e) {
          if (!e?.notHere) throw e
          invalidateMediaCapabilities()
        }
      }
    }

    const intent = await media.uploadIntent({ mime, sizeBytes, sha256, type }, tier)

    if (!intent.deduped) {
      await putBytes(intent.presignedPutUrl, file, onProgress, signal)
      await media.complete(intent.mediaId)
    } else onProgress?.(1)

    /* Poll until the worker settles. Deduped assets are READY immediately. */
    let last = null
    for (let i = 0; i < maxPolls; i++) {
      /* RN: no DOMException on native. The loop and every caller only ever
         read `.name`, which this preserves. */
      if (signal?.aborted) throw abortError()
      last = await media.status(intent.mediaId)
      if (last.status === 'READY') return last
      if (MEDIA_STATUS_FAILED.has(last.status)) {
        const err = new Error(last.errorMessage || `Upload failed (${last.status})`)
        err.status = last.status
        throw err
      }
      await new Promise(r => setTimeout(r, pollMs))
    }
    const err = new Error('Timed out waiting for media processing')
    err.status = last?.status || 'TIMEOUT'
    throw err
  },
}

/* RN: `putBytes` moved to ../platform/files.js and is imported at the top.
   The web version was a bare XHR purely for upload-progress events; the native
   one is expo-file-system's `createUploadTask`, which gives the same progress
   callback AND streams from disk — the reason to prefer it, since buffering a
   512 MB video into JS memory is not survivable on a phone.

   Both properties the web comment called out still hold: no credentials and no
   app headers go to the presigned URL (it is a FOREIGN origin and the URL
   itself is the auth), and Content-Type must match the mime the intent was
   issued for or storage rejects the PUT. */

/**
 * upload-url → PUT → complete → poll until the image can be shown (PARTIAL / READY). Resolves to the same shape the
 * legacy status endpoint answers, so callers (post / story composers) need no branch: `mediaId` is the media asset
 * id a post attaches. Throws `{ notHere: true }` when the API is absent or switched off.
 */
async function uploadOptimizedImage(file, { mime, sizeBytes, sha256, tier, onProgress, signal, pollMs, maxPolls }) {
  let ticket
  try {
    ticket = await media.imageUploadUrl({ mime, sizeBytes, sha256, surface: 'POST_MEDIA', fileName: file.fileName || file.name }, tier)
  } catch (e) {
    if (NOT_HERE.has(e?.status) || e?.code === 'IMAGE_PIPELINE_OFF') { const x = new Error('optimized image upload unavailable'); x.notHere = true; throw x }
    throw e
  }
  await putBytes(ticket.uploadUrl, file, onProgress, signal)
  await media.imageComplete(ticket.imageId)

  let last = null
  for (let i = 0; i < maxPolls; i++) {
    if (signal?.aborted) throw abortError()
    last = await media.imageStatus(ticket.imageId)
    if (IMAGE_DISPLAYABLE.has(last?.status)) {
      return {
        mediaId: ticket.imageId,
        type: 'IMAGE',
        status: 'READY',
        width: last.width ?? null,
        height: last.height ?? null,
        durationMs: null,
        blurhash: last.placeholder?.type === 'blurhash' ? last.placeholder.value : null,
        thumbhash: last.placeholder?.type === 'thumbhash' ? last.placeholder.value : null,
        dominantColor: last.placeholder?.dominantColor ?? null,
        storedBytes: sizeBytes,
        errorMessage: null,
        renditions: [],
        optimized: true,
      }
    }
    if (IMAGE_FAILED.has(last?.status)) {
      const err = new Error(last.errorMessage || (last.status === 'REJECTED' ? 'This image can’t be used.' : 'The image could not be processed.'))
      err.status = last.status === 'REJECTED' ? 'FAILED_VALIDATION' : 'FAILED_PROCESSING'
      err.code = last.errorCode || undefined
      throw err
    }
    await new Promise(r => setTimeout(r, pollMs))
  }
  const err = new Error('Timed out waiting for media processing')
  err.status = last?.status || 'TIMEOUT'
  throw err
}

function abortError() {
  const e = new Error('Aborted')
  e.name = 'AbortError'
  return e
}

/** Live dependencies for lib/optimizedPublish (by-id post/story publishing from the optimized image pipeline). */
export const optimizedPublishDeps = {
  capabilities: () => mediaCapabilities(),
  upload: (file, opts) => media.upload(file, opts),
  imageStatus: id => media.imageStatus(id),
}
