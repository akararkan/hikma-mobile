/* =========================================================
   Media domain types + the MediaGateway contract.

   The pipeline: upload-intent -> client PUTs bytes straight to
   storage -> complete -> poll status until READY / FAILED_*.
   `upload()` runs the whole thing; the rest are the primitives
   (and the moderation / appeal surface for a held file).

   "A file" is whatever the picker handed back — `{ uri, name,
   type, fileSize }` — normalise with `toUploadFile()` first.
   ========================================================= */

export type MediaUploadType = 'IMAGE' | 'AUDIO' | 'VIDEO' | 'FILM' | 'VIDEO_CLIP'
export type MediaTierName = 'DATA_SAVER' | 'STANDARD' | 'HIGH'

/** MediaStatusResponse.status — READY is terminal-good, FAILED_* terminal-bad. */
export type MediaProcessingStatus =
  | 'PENDING_UPLOAD' | 'UPLOADED' | 'PROCESSING' | 'READY'
  | 'FAILED_VALIDATION' | 'FAILED_MODERATION' | 'FAILED_PROCESSING'

/** Video pipeline adds PLANNING/PARTIAL (playable, better renditions coming). */
export type VideoProcessingStatus =
  | 'PENDING_UPLOAD' | 'UPLOADED' | 'VALIDATING' | 'PLANNING' | 'PROCESSING'
  | 'PARTIAL' | 'READY' | 'REJECTED' | 'FAILED'

/** A picker asset or normalised upload file. */
export interface UploadFile {
  uri: string
  name?: string
  type?: string
  mimeType?: string
  fileSize?: number
  size?: number
  [k: string]: any
}

export interface UploadIntentRequest {
  mime: string
  sizeBytes: number
  sha256?: string | null
  type?: MediaUploadType | string
}

export interface UploadIntent {
  mediaId: string
  /** null when `deduped` — nothing to upload. */
  presignedPutUrl: string | null
  deduped?: boolean
  status?: MediaProcessingStatus | string
  [k: string]: any
}

export interface MediaRendition { [k: string]: any }

/** GET /media/assets/{id}. */
export interface MediaAsset {
  mediaId: string
  type: MediaUploadType | string
  status: MediaProcessingStatus | string
  width?: number | null
  height?: number | null
  durationMs?: number | null
  blurhash?: string | null
  storedBytes?: number | null
  errorMessage?: string | null
  renditions?: MediaRendition[]
  [k: string]: any
}

export interface VideoAsset extends Omit<MediaAsset, 'status'> {
  status: VideoProcessingStatus | string
  progress?: number
  etaSeconds?: number | null
}

export interface VideoLimits {
  maxUploadBytes?: number
  [k: string]: any
}

export type MediaReviewStatus =
  | 'PENDING_SCAN' | 'SCANNING' | 'APPROVED' | 'REVIEW' | 'REJECTED' | 'SCAN_FAILED'
export type MediaAppealStatus = 'NONE' | 'OPEN' | 'UPHELD' | 'OVERTURNED'

/** GET /media/{id}/status — owner or moderator only; never carries a score. */
export interface MediaModerationStatus {
  id: string
  status: MediaReviewStatus
  reason?: string
  /** The file's URLs currently serve to everyone. */
  public: boolean
  appeal: { status: MediaAppealStatus; canAppeal: boolean; deadline?: string }
  updatedAt?: string
}

export interface MediaUploadOptions {
  type?: MediaUploadType | string
  tier?: MediaTierName | string
  /** Fraction 0..1 over the BYTE TRANSFER only. */
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  pollMs?: number
  maxPolls?: number
}

export interface MediaGateway {
  /* ---- primitives ---- */
  uploadIntent(req: UploadIntentRequest, tier?: MediaTierName | string): Promise<UploadIntent>
  /** 202, empty body. */
  complete(id: string): Promise<any>
  status(id: string): Promise<MediaAsset>
  moderation(id: string): Promise<MediaModerationStatus>
  /** Contest a restriction (owner). One appeal per decision. */
  appeal(id: string, text: string): Promise<MediaModerationStatus>
  /** Hard delete; a second call is 404. */
  remove(id: string): Promise<any>

  /* ---- video pipeline ---- */
  videoLimits(useCase?: string): Promise<VideoLimits>
  videoStatus(id: string): Promise<VideoAsset>

  /** SHA-256 hex of the file, or null on any failure (it is optional). */
  sha256Of(asset: UploadFile): Promise<string | null>

  /** The whole pipeline in one call -> the final READY MediaAsset.
   *  Rejects with an Error carrying `.status` (FAILED_* / TIMEOUT) or `.code` (size caps). */
  upload(file: UploadFile, opts?: MediaUploadOptions): Promise<MediaAsset>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    media: MediaGateway
  }
}
