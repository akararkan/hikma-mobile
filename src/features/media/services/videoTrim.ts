/* =========================================================
   "Too large? Trim to fit" — the way out of the 30 MiB rule.

   What this app can and cannot do on-device, stated plainly:
   - There is NO general video re-encoder installed (no bitrate
     control), so a "Reduce size" that re-compresses a clip at a
     chosen quality is NOT offered — and not faked.
   - There IS the local `video-composer` native module
     (AVFoundation / Media3 Transformer): it can cut a clip and
     write a new mp4. We use it to cut the clip to the length that
     fits, then MEASURE the result against the limit (the export
     may be re-encoded, so the size is never assumed) and shrink
     the cut again if needed — at most three attempts.
   - Without the module (an older dev client) the iOS system
     picker's own trim editor is the fallback, as before.

   If a real re-encode is wanted later it needs a native module
   that exposes a target bitrate (e.g. a Media3 Transformer /
   AVAssetWriter wrapper with `videoBitrate`); the server
   re-encodes anyway, so the on-device pass must stay high quality.
   ========================================================= */
import { Alert } from 'react-native'
import { composeVideo, hasVideoComposer } from '../../../../modules/video-composer'
import { sizeOf } from '@/shared/platform/files'
import { checkAssets, type UploadContext } from './fileMeta'
import {
  VIDEO_MAX_BYTES, pickTrimmedVideo, secondsThatFit, videoSizeLine, videoTooLargeText, type VideoLang,
} from './videoLimit'

/** The slice of a picked video asset this file reads and re-creates. */
export interface VideoAsset {
  uri: string
  duration?: number | null        // ms (expo-image-picker)
  fileSize?: number | null
  size?: number | null
  fileName?: string | null
  name?: string | null
  mimeType?: string | null
  type?: string | null
  [k: string]: any
}

const MAX_ATTEMPTS = 3

/** Can this device cut a clip itself (the composer module is present)? */
export const canTrimToFit = hasVideoComposer

/**
 * Cuts the FIRST part of `asset` that fits under `maxBytes` and returns the new asset, or null when it could not be done
 * (no composer, unknown duration, an export that never got under the limit). The size is measured after every export.
 */
export async function trimToFit(asset: VideoAsset, bytes: number, maxBytes: number = VIDEO_MAX_BYTES): Promise<VideoAsset | null> {
  if (!hasVideoComposer || !asset?.uri || !asset.duration || asset.duration <= 0) return null
  const fit = secondsThatFit(bytes, asset.duration, maxBytes)
  if (!fit) return null
  let endMs = Math.min(fit * 1000, asset.duration)
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const out = await composeVideo([{ uri: asset.uri, startMs: 0, endMs }])
    const size = await sizeOf({ uri: out.uri })
    if (!size) return null
    if (size <= maxBytes) {
      return {
        ...asset,
        uri: out.uri,
        duration: out.durationMs,
        fileSize: size,
        size,
        mimeType: 'video/mp4',
        fileName: `${String(asset.fileName || asset.name || 'video').replace(/\.[^.]+$/, '')}-trimmed.mp4`,
      }
    }
    /* The export was bigger than the estimate (a re-encode at a different bitrate): scale by what was MEASURED. */
    const next = Math.floor(out.durationMs * (maxBytes / size) * 0.9)
    if (next < 1000) return null
    endMs = next
  }
  return null
}

export interface OfferOptions {
  asset: VideoAsset
  bytes: number
  lang?: VideoLang
  /** The upload context, so the trimmed result is re-checked with the same caps (post, story, chat, qna…). */
  context: UploadContext
  /** The screen continues its normal flow with the new, within-limit asset. */
  onAsset: (asset: VideoAsset) => void
  onChooseAnother?: () => void
  /** Called with a sentence for the person when trimming did not work. */
  onProblem?: (message: string) => void
}

/**
 * The alert shown when a picked video is over the limit: size next to the limit, how much of it fits, and a way out.
 * At most three buttons (Android's limit): the primary action, "Choose another", "Cancel".
 */
export function offerVideoTooLarge(o: OfferOptions): void {
  const fit = secondsThatFit(o.bytes, o.asset.duration)
  const lines = [
    videoTooLargeText(o.lang ?? 'en'),
    videoSizeLine(o.bytes) + (fit ? ` About ${fit} seconds of it fits.` : ''),
  ]
  const retry = (a: VideoAsset, b: number) => offerVideoTooLarge({ ...o, asset: a, bytes: b })

  const accept = (a: VideoAsset): boolean => {
    const { ok, rejected } = checkAssets([a as any], o.context)
    if (rejected.length) { retry(a, rejected[0]!.bytes || o.bytes); return false }
    o.onAsset((ok[0] ?? a) as VideoAsset)
    return true
  }

  const primary = canTrimToFit && fit
    ? {
      text: `Trim to fit (first ${fit} s)`,
      onPress: () => {
        void (async () => {
          try {
            const t = await trimToFit(o.asset, o.bytes)
            if (!t) { o.onProblem?.('This video could not be trimmed to fit. Choose a shorter one.'); return }
            accept(t)
          } catch {
            o.onProblem?.('This video could not be trimmed. Try the editor or choose another.')
          }
        })()
      },
    }
    : {
      text: 'Trim video',
      onPress: () => {
        void (async () => {
          try {
            const t = await pickTrimmedVideo(fit)
            if (t) accept(t as VideoAsset)
          } catch {
            o.onProblem?.('The video editor could not be opened.')
          }
        })()
      },
    }

  Alert.alert('Video too large', lines.join('\n\n'), [
    primary,
    ...(o.onChooseAnother ? [{ text: 'Choose another', onPress: o.onChooseAnother }] : []),
    { text: 'Cancel', style: 'cancel' as const },
  ])
}

/**
 * One call for a screen that picks a single video: if it is within the limit, returns it; if it is over the
 * 30 MiB rule, shows the size next to the limit with Trim to fit / Choose another (offerVideoTooLarge) and returns
 * null — the trimmed result then arrives through `onAsset`, so the screen continues exactly as for a fresh pick.
 * A video whose size cannot be read locally passes (the server's cap is authoritative).
 */
export function guardPickedVideo<A extends { fileSize?: number | null; size?: number | null; duration?: number | null }>(
  asset: A,
  o: Omit<OfferOptions, 'asset' | 'bytes' | 'onAsset'> & { onAsset: (asset: A) => void },
): A | null {
  const { rejected } = checkAssets([asset as any], o.context)
  const over = rejected.find(v => v.code === 'VIDEO_TOO_LARGE')
  if (!over) return asset
  offerVideoTooLarge({ ...o, asset: asset as unknown as VideoAsset, bytes: over.bytes || 0, onAsset: a => o.onAsset(a as unknown as A) })
  return null
}
