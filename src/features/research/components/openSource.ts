/* Opening a paper's source INSIDE the app (owner, 2026-12-27: "every pdf source must be read in the application"):
   an uploaded file (or a link to a PDF) in the document reader, any other link in the in-app browser, and a source
   that points at one of the paper's own attached files on the paper's Files screen. */
import { openResource } from '@/features/media/document/documentViewerBus'
import { toast } from '@/shared/ui'
import type { SourceItem } from './types'

export async function openResearchSource(s: SourceItem | null | undefined, openPaperFiles: () => void): Promise<void> {
  if (!s) return
  const target = s.fileUrl || s.href
  if (target && /^https?:/i.test(target)) {
    if (!(await openResource(target, { name: s.fileName, mime: s.mimeType, size: s.fileSize }))) toast.error('Could not open this source.')
    return
  }
  /* A MEDIA_FILE source points at an attached document — the paper's own preview renders it and keeps the download
     counter honest. */
  if (s.href || s.type === 'MEDIA_FILE') openPaperFiles()
}
