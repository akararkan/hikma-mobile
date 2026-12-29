/* =========================================================
   Upload a question's cover picture.

   The cover is a MEDIA ASSET, not a field of the question: the
   picture goes up through the shared media pipeline (optimized
   image path when the server offers it, upload-intent otherwise),
   the call resolves once the asset is READY, and the question is
   then created / patched with just `coverMediaId` (QNA_V2 §4).
   ========================================================= */
import { api } from '@/shared/api'
import { toUploadFile } from '@/shared/platform/files'

export interface CoverFile { uri: string; fileName?: string | null; mimeType?: string | null; width?: number | null; height?: number | null }

/** Resolves to the media id to send as `coverMediaId`. `onProgress` is 0..1 for the byte transfer. */
export async function uploadCoverAsset(
  draft: CoverFile, opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<string> {
  const file = toUploadFile({ uri: draft.uri, fileName: draft.fileName, mimeType: draft.mimeType || 'image/jpeg' }, 'cover.jpg') as any
  const status: any = await api.media.upload(file, { type: 'IMAGE', onProgress: opts.onProgress, signal: opts.signal })
  const id = String(status?.mediaId ?? status?.id ?? '')
  if (!id) throw Object.assign(new Error('The upload finished without a media id.'), { status: 502, code: 'UPLOAD_FAILED' })
  return id
}
