/* =========================================================
   Media server-state hooks.

   · useMediaStatus / useVideoStatus poll an asset until it
     settles (READY / FAILED_*), then stop — the interval is a
     function of the data, so no timer outlives the answer.
   · useMediaReview reads the owner's moderation status and
     keeps asking only while it can still change.
   · useUploadMedia runs the whole pipeline; progress is
     delivered through the caller's `onProgress`.
   · useAppealRestriction is OPTIMISTIC: the appeal flips to
     OPEN immediately, rolls back on failure, reconciles after.

   Mutations keep the default `networkMode: 'online'`: an offline
   upload/appeal is HELD (pending) and runs on reconnect. Queries
   pause while offline and resume on reconnect.
   ========================================================= */
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiMutation, useApiQuery } from '@/shared/query/hooks'
import { isMoving, reviewState } from '../services/mediaModeration'
import { appealRestriction, uploadAndAttach, type UploadAndAttachOptions, type UploadAndAttachResult } from '../services/useCases'
import type {
  MediaAsset, MediaModerationStatus, MediaUploadOptions, UploadFile, VideoAsset, VideoLimits,
} from '../types'

export const mediaKeys = {
  all: ['media'] as const,
  asset: (id: string) => ['media', 'asset', id] as const,
  video: (id: string) => ['media', 'video', id] as const,
  review: (id: string) => ['media', 'review', id] as const,
  videoLimits: (useCase: string) => ['media', 'video-limits', useCase] as const,
}

const SETTLED = new Set(['READY', 'FAILED_VALIDATION', 'FAILED_MODERATION', 'FAILED_PROCESSING', 'REJECTED', 'FAILED'])

export function useMediaStatus(id: string | undefined, pollMs = 1500) {
  return useApiQuery<MediaAsset>(mediaKeys.asset(id ?? ''), () => api.media.status(id as string), {
    enabled: !!id,
    refetchInterval: q => (q.state.data && SETTLED.has(String(q.state.data.status)) ? false : pollMs),
  })
}

export function useVideoStatus(id: string | undefined, pollMs = 2000) {
  return useApiQuery<VideoAsset>(mediaKeys.video(id ?? ''), () => api.media.videoStatus(id as string), {
    enabled: !!id,
    refetchInterval: q => (q.state.data && SETTLED.has(String(q.state.data.status)) ? false : pollMs),
  })
}

/** The size the client should pre-check a video against — stable for the session. */
export function useVideoLimits(useCase = 'post') {
  return useApiQuery<VideoLimits>(mediaKeys.videoLimits(useCase), () => api.media.videoLimits(useCase), { staleTime: 60 * 60_000 })
}

/** The owner's view of a file under review. A 403/404 is the answer "not yours", not a retry case. */
export function useMediaReview(assetId: string | undefined) {
  return useApiQuery<MediaModerationStatus>(mediaKeys.review(assetId ?? ''), () => api.media.moderation(assetId as string), {
    enabled: !!assetId,
    retry: false,
    refetchInterval: q => {
      const data = q.state.data
      return data && isMoving(reviewState(data)) ? 15_000 : false
    },
  })
}

/** One file through the whole pipeline -> its READY asset. */
export function useUploadMedia() {
  return useApiMutation<{ file: UploadFile; options?: MediaUploadOptions }, MediaAsset>(
    ({ file, options }) => api.media.upload(file, options),
  )
}

/** Several files: upload each, then `attach` it (see uploadAndAttach). */
export function useUploadAndAttach<R>() {
  return useApiMutation<{ files: UploadFile[]; options: UploadAndAttachOptions<R> }, UploadAndAttachResult<R>>(
    ({ files, options }) => uploadAndAttach<R>(api.media, files, options),
  )
}

export function useRemoveMedia() {
  return useApiMutation<string, unknown>(id => api.media.remove(id))
}

type ReviewSnap = { prev?: MediaModerationStatus }

export function useAppealRestriction(assetId: string) {
  const qc = useQueryClient()
  const key = mediaKeys.review(assetId)
  return useApiMutation<string, MediaModerationStatus>(
    text => appealRestriction(api.media, assetId, text),
    {
      onMutate: async (): Promise<ReviewSnap> => {
        await qc.cancelQueries({ queryKey: key })
        const prev = qc.getQueryData<MediaModerationStatus>(key)
        qc.setQueryData<MediaModerationStatus>(key, r => r && { ...r, appeal: { ...r.appeal, status: 'OPEN', canAppeal: false } })
        return { prev }
      },
      onError: (_e, _v, ctx) => {
        const prev = (ctx as ReviewSnap | undefined)?.prev
        if (prev) qc.setQueryData(key, prev)
      },
      onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
    },
  )
}
