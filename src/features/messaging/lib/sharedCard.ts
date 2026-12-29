/* =========================================================
   Shared-content card in a chat (brief §21; contract §6) — pure view-model.
   The card is rendered from a REFERENCE the server re-evaluates per viewer at
   read time: when the content is deleted, made private, blocked or not approved,
   the SAME message arrives as `available:false` and the card shows
   "This content isn't available" with NO thumbnail, author or caption.
   ========================================================= */
export type SharedKind = 'POST' | 'REEL' | 'STORY' | 'PROFILE'

export interface WireShare {
  contentType: SharedKind
  contentId: string
  available: boolean
  unavailableReason?: string | null
  author?: { id: string; username?: string; fullName?: string; profileImage?: string | null } | null
  label?: string | null
  caption?: string | null
  thumbnailUrl?: string | null
  width?: number | null
  height?: number | null
  aspectRatio?: number | null
  durationMs?: number | null
  carouselCount?: number | null
  route?: string | null
}

export interface CardModel {
  available: boolean
  kind: SharedKind
  authorName: string
  authorImage: string | null
  caption: string | null
  thumbnail: string | null
  /** Clamped width/height of the reserved media box — real shape, never a forced square. */
  aspect: number
  showPlay: boolean
  duration: string | null
  carousel: string | null
  route: string | null
}

const MIN_ASPECT = 0.56   // 9:16 is the tallest we show
const MAX_ASPECT = 1.91   // 1.91:1 is the widest

export const clampAspect = (a: number | null | undefined, fallback = 1): number => {
  const v = typeof a === 'number' && Number.isFinite(a) && a > 0 ? a : fallback
  return Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, v))
}

/** m:ss for a reel's duration in ms. */
export function durationText(ms: number | null | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function cardModel(share: WireShare | null | undefined, opts: { requestPending?: boolean } = {}): CardModel | null {
  if (!share || !share.contentType) return null
  if (!share.available) {
    return { available: false, kind: share.contentType, authorName: '', authorImage: null, caption: null, thumbnail: null, aspect: 1, showPlay: false, duration: null, carousel: null, route: null }
  }
  const aspect = clampAspect(share.aspectRatio ?? (share.width && share.height ? share.width / share.height : null))
  return {
    available: true,
    kind: share.contentType,
    authorName: share.author?.fullName || share.author?.username || '',
    authorImage: share.author?.profileImage ?? null,
    caption: share.caption ? String(share.caption).slice(0, 140) : null,
    /* Cards in a message REQUEST carry no media until the user accepts (§21). */
    thumbnail: opts.requestPending ? null : share.thumbnailUrl ?? null,
    aspect,
    showPlay: share.contentType === 'REEL',
    duration: share.contentType === 'REEL' ? durationText(share.durationMs) : null,
    carousel: share.carouselCount && share.carouselCount > 1 ? `1/${share.carouselCount}` : null,
    route: share.route ?? null,
  }
}
