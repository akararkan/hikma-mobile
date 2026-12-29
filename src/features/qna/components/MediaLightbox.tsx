/* =========================================================
   An answer's or a comment's image or video, full screen — now THE shared
   viewer (media viewer brief, docs/media/BRIEF.md: one viewer, no copies).
   This file only keeps the old call shape: a screen sets `item`, the shared
   viewer opens (pinch, double tap, swipe down to close, Back), and the
   screen's state is handed back at once.
   Comment and answer media carry no per-item moderation state; it opens only
   where the screen already shows it inline (decision 3 and 6 of the brief).
   Plus the one place this domain opens an external document.
   ========================================================= */
import React from 'react'
import { toast } from '@/shared/ui'
import { openMediaViewer } from '@/features/media/viewer/mediaViewerBus'
import { openResource } from '@/features/media/document/documentViewerBus'

export interface LightboxItem {
  url: string
  kind: 'IMAGE' | 'VIDEO'
  caption?: string | null
}

export function MediaLightbox({ item, onClose }: { item: LightboxItem | null; onClose: () => void }) {
  React.useEffect(() => {
    if (!item) return
    openMediaViewer([{ type: item.kind, url: item.url, status: 'approved', alt: item.caption ?? null }], 0)
    /* the shared viewer owns it now: the screen's `item` goes back to null, so the same picture can open again (the
       re-run this causes finds `item` null and does nothing) */
    onClose()
  }, [item, onClose])
  return null
}

/** Documents, link chips and URL sources, read INSIDE the app (owner, 2026-12-27: "every pdf … must be read in the
 *  application"): a PDF or other document opens in the in-app reader, a web page in the in-app browser. */
export async function openInApp(url: string | null | undefined, hint: { name?: string | null; mime?: string | null; size?: number | null } = {}) {
  if (!url) return
  if (!(await openResource(url, hint))) toast.error('Could not open this.')
}

/** A source: its uploaded file if it has one (in the reader), otherwise its link. */
export function openSourceInApp(s: { href?: string | null; fileUrl?: string | null; fileName?: string | null; mimeType?: string | null; fileSize?: number | null } | null | undefined) {
  if (!s) return
  void openInApp(s.fileUrl || s.href, { name: s.fileName, mime: s.mimeType, size: s.fileSize })
}
