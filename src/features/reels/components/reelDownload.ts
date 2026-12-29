/* =========================================================
   Download (Reels Viewer §5.1 P3, REELS_VIEWER.md v2 §C).

   Offered only when the server says `permissions.download` —
   the creator allowed it AND the viewer may see the reel. The
   watermark ("@handle · Nibras") is burned in server-side, so
   the file this saves is never the creator's clean original.

   start → poll until READY (the job can take a few seconds) →
   fetch into the app cache → save to the photo library, or the
   share sheet when photo access is refused.
   ========================================================= */
import { api, errorText } from '@/shared/api'
import * as MediaLibrary from '@/shared/device/media-library-legacy'
import * as Sharing from '@/shared/device/sharing'
import { toLocalFile } from '@/features/media/services/localFile'
import { toast } from '@/shared/ui'
import { reelErrorText, type ReelStrings } from '@/features/reels/lib/viewerStrings'
import { awaitDownloadUrl } from '@/features/reels/lib/download'

const inFlight = new Set<string>()

export async function downloadReel(reelId: string, S: ReelStrings, lang: string): Promise<void> {
  if (inFlight.has(reelId)) return
  inFlight.add(reelId)
  try {
    toast.info(S.downloadPreparing)
    const first = await api.reels.startDownload(reelId)
    const url = await awaitDownloadUrl(reelId, id => api.reels.downloadStatus(id), first)
    const file = await toLocalFile(url, `nibras-reel-${reelId}.mp4`)
    const perm = await MediaLibrary.requestPermissionsAsync()
    if (perm.granted) {
      await MediaLibrary.saveToLibraryAsync(file)
      toast.ok(S.savedToPhotos)
    } else if (await Sharing.isAvailableAsync()) {
      /* Photo access refused: the share sheet still lets them keep the file. */
      await Sharing.shareAsync(file, { mimeType: 'video/mp4' })
    } else {
      toast.warn(S.photoAccess)
    }
  } catch (e: any) {
    toast.error(e?.code === 'DOWNLOAD_DISABLED' ? S.downloadOff : reelErrorText(e, lang, e?.status != null ? errorText(e) : S.actionFailed))
  } finally {
    inFlight.delete(reelId)
  }
}
