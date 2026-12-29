/* =========================================================
   Which media may open in THE full-screen viewer, and where it starts
   (media viewer brief, docs/media/BRIEF.md §4–§5).

   Pure: no React. The rule itself is mediaIndicator.ts (the brief's
   Appendix A, tested as is); this file only adapts the app's media
   items to it:
   · post media carries the server's per-item `status` (PostMediaDto.status,
     additive 2026-12-26). Missing → not approved → never opens (fail closed);
   · a withheld item (quarantined asset, no address) never opens;
   · OTHER files (attachments) are not media: they never enter the viewer;
   · avatars and covers carry no moderation state — a real photo the app can
     already show counts as approved (decision 6); a monogram or a default
     cover is no photo at all and opens nothing.
   ========================================================= */
import { isViewerOpenable, viewerStartIndex, type MediaItem } from '../../../shared/lib/mediaIndicator.ts'
import type { LayoutMediaItem } from './layoutItems.ts'

/** The app's media item → the brief's MediaItem. */
export function indicatorItemOf(m: LayoutMediaItem | null | undefined): MediaItem {
  const kind = String(m?.type || '').toUpperCase() === 'VIDEO' ? 'video' : 'image'
  const url = m && !m.withheld && typeof m.url === 'string' && m.url.length > 0 ? m.url : null
  const status = typeof m?.status === 'string' ? m.status.trim().toLowerCase() : null
  return { kind, url, status }
}

/** Pictures and videos only (attachments are rows, not media). */
export function isVisualMedia(m: LayoutMediaItem | null | undefined): boolean {
  const t = String(m?.type || 'IMAGE').toUpperCase()
  return t === 'IMAGE' || t === 'VIDEO'
}

export interface ViewerSlice {
  /** The items the viewer pages through: the openable ones, in post order. */
  items: LayoutMediaItem[]
  /** Where the viewer opens: the tapped item's place among them. */
  index: number
}

/**
 * The viewer's items and start page for a tap on `media[tapped]`, or null when the tapped item may not open
 * (pending, rejected, withheld, no address, not a picture or video, out of range). Never throws.
 */
export function viewerSlice(media: readonly (LayoutMediaItem | null | undefined)[] | null | undefined, tapped: number): ViewerSlice | null {
  const list = (media || []).map(m => (m && isVisualMedia(m) ? m : null))
  const indicator = list.map(m => (m ? indicatorItemOf(m) : { kind: 'image' as const, url: null, status: null }))
  if (!Number.isInteger(tapped)) return null
  const index = viewerStartIndex(indicator, tapped)
  if (index < 0) return null
  const items = list.filter((m, i): m is LayoutMediaItem => !!m && isViewerOpenable(indicator[i]!))
  return items.length ? { items, index } : null
}

/**
 * An avatar or cover as a viewer item — null when there is no real photo (no address, or the server withheld it).
 * `full` is the largest variant the client has, `thumb` the one already on screen (shown first while `full` loads).
 */
export function profilePhotoItem(full: string | null | undefined, opts: { thumb?: string | null; withheld?: boolean; alt?: string | null } = {}): LayoutMediaItem | null {
  if (opts.withheld) return null
  const url = typeof full === 'string' && full.trim().length > 0 ? full : null
  if (!url) return null
  return {
    type: 'IMAGE',
    url,
    status: 'approved',
    variants: opts.thumb && opts.thumb !== url ? { thumb: opts.thumb, full: url } : null,
    alt: opts.alt ?? null,
  }
}
