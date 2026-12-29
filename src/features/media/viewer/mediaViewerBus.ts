/* =========================================================
   openMediaViewer() — the ONE way any screen opens the full-screen viewer
   (media viewer brief §4–§5). A single <MediaViewerHost/> mounted in the app
   shell draws it, so avatars, covers, feed cards, the post screen and comment
   images all share one viewer instance.

   · Gate first: only items viewerSlice() lets through (approved, with an
     address) are paged; a tap on an item that may not open does nothing.
   · Two fast taps open ONE viewer: a request while one is open is ignored.
   · `from` (the tapped view) lets the viewer grow out of the thumbnail and
     gives screen-reader focus back to it on close.
   · Feed players read useMediaViewerOpen() and pause while it is up
     (only one player alive).
   ========================================================= */
import React from 'react'
import { AccessibilityInfo, findNodeHandle, type View } from 'react-native'
import type { WindowRect } from '@/shared/lib/zoomMath'
import type { LayoutMediaItem } from '@/features/media/lib/layoutItems'
import { viewerSlice } from '@/features/media/lib/viewerItems'

export interface MediaViewerRequest {
  key: number
  items: LayoutMediaItem[]
  index: number
  origin: WindowRect | null
  canDownload?: boolean
  onDownload?: (index: number) => void
  /** The tapped thumbnail: screen-reader focus returns to it when the viewer closes. */
  returnFocusTo?: View | null
}

export interface OpenOptions {
  /** The tapped view: the viewer grows from it, and focus returns to it. */
  from?: View | null
  canDownload?: boolean
  onDownload?: (index: number) => void
}

let current: MediaViewerRequest | null = null
let pending = false
let seq = 0
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }

function subscribe(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/**
 * Open the viewer on `media[tapped]`. Returns false (and opens nothing) when that item may not open or a viewer is
 * already open or opening.
 */
export function openMediaViewer(media: readonly (LayoutMediaItem | null | undefined)[] | null | undefined, tapped: number, opts: OpenOptions = {}): boolean {
  if (current || pending) return false
  const slice = viewerSlice(media, tapped)
  if (!slice) return false
  const show = (origin: WindowRect | null) => {
    pending = false
    if (current) return
    current = { key: ++seq, items: slice.items, index: slice.index, origin, canDownload: opts.canDownload, onDownload: opts.onDownload, returnFocusTo: opts.from ?? null }
    emit()
  }
  const node = opts.from
  if (!node || typeof node.measureInWindow !== 'function') { show(null); return true }
  pending = true
  try {
    node.measureInWindow((x, y, w, h) => show(w > 1 && h > 1 ? { x, y, width: w, height: h } : null))
  } catch {
    show(null)
  }
  return true
}

export function closeMediaViewer() {
  const was = current
  current = null
  pending = false
  emit()
  /* Focus returns to the thumbnail (brief §5), once the modal is gone. */
  const node = was?.returnFocusTo
  if (node) {
    setTimeout(() => {
      try { const h = findNodeHandle(node); if (h) AccessibilityInfo.setAccessibilityFocus(h) } catch { /* unmounted */ }
    }, 250)
  }
}

export function useMediaViewerRequest(): MediaViewerRequest | null {
  return React.useSyncExternalStore(subscribe, () => current, () => current)
}

/** True while the full-screen viewer is up: in-card players pause so only one player is alive. */
export function useMediaViewerOpen(): boolean {
  return React.useSyncExternalStore(subscribe, () => current != null, () => current != null)
}
