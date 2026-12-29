/* Public API of the media feature. Types, use cases, query keys and hooks only —
   components are reached through their own paths, never imported from here
   (keeps the dependency graph acyclic). */
export type * from './types'
export {
  MEDIA_SIZE_LIMITS, precheckUpload, classifyUploadError, uploadAndAttach, appealRestriction,
  type Precheck, type UploadFailure, type UploadAndAttachOptions, type UploadAndAttachResult,
} from './services/useCases'
export {
  mediaKeys, useMediaStatus, useVideoStatus, useVideoLimits, useMediaReview,
  useUploadMedia, useUploadAndAttach, useRemoveMedia, useAppealRestriction,
} from './hooks/queries'

/* Pure helpers and constants that other features consume (re-exported so they
   never import this feature's HTTP driver directly). */
export { CHUNK_THRESHOLD, refFrom, uploadChunked, uploadSessionChunks } from './services/uploads.js'
export { UPLOAD_KIND_VIDEO_HEADERS, optimizedPublishDeps } from './services/media.js'
export { publishByImageIds, type PublishResult } from './lib/optimizedPublish'
