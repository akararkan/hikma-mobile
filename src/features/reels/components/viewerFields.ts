/* =========================================================
   Typed access to the additive Reels-viewer fields the adapter
   parks on `post._viewer` (backend docs/feed/REELS_VIEWER.md §1).
   Every accessor has a fallback for an older server (no
   `_viewer`) and for rows that arrived through the post read
   rather than the reels engine.
   ========================================================= */
import type { ViewPost } from '@/features/reels/components/types'

export interface ReelViewerFields {
  handle: string | null
  displayName: string | null
  verified: boolean | null
  hasActiveStory: boolean
  followState: string | null
  publishedAt: string | null
  editedAt: string | null
  tags: string[]
  mentions: { id: string; handle: string }[]
  sound: { id: string | null; title: string; authorHandle: string | null; hasAudio: boolean } | null
  captionTracks: { language: string; label: string; url: string | null }[]
  saves: number | null
  reposts: number | null
  countsVisible: { likes?: boolean; views?: boolean } | null
  viewer: { liked?: boolean; saved?: boolean; reposted?: boolean; following?: boolean } | null
  permissions: { comments?: boolean; share?: boolean; download?: boolean; remix?: boolean; repost?: boolean } | null
  featuredComment: { id: string | null; handle: string; text: string } | null
  repostedBy: { id: string; handle: string; displayName: string; at: string | null } | null
  ownerStatus: { state: string | null; reasonCategory: string | null; canAppeal: boolean; appealMediaId: string | null; at: string | null } | null
  /** v2: set on a reel made by "Remix" — `available: false` when the original is gone. */
  remixOf: { reelId: string | null; authorId: string | null; authorHandle: string; available: boolean } | null
  /** v2: HLS variant playlists, lowest first (empty on legacy videos). */
  renditions: { rung: number; width: number | null; height: number | null; bitrate: number | null; hlsUrl: string | null; mp4Url: string | null }[]
  /** v2: the rendition closest to 480p, for players that cannot cap bitrate (expo-video). */
  dataSaverUrl: string | null
}

const EMPTY: ReelViewerFields = {
  handle: null, displayName: null, verified: null, hasActiveStory: false, followState: null,
  publishedAt: null, editedAt: null, tags: [], mentions: [], sound: null, captionTracks: [],
  saves: null, reposts: null, countsVisible: null, viewer: null, permissions: null,
  featuredComment: null, repostedBy: null, ownerStatus: null,
  remixOf: null, renditions: [], dataSaverUrl: null,
}

export function viewerOf(post: ViewPost | null | undefined): ReelViewerFields {
  const v = post?._viewer as Partial<ReelViewerFields> | null | undefined
  return v ? { ...EMPTY, ...v } : EMPTY
}

/** §4.1: the publish instant, never the upload time — falls back to createdAt on old servers. */
export function publishedAtOf(post: ViewPost | null | undefined): string | null {
  return viewerOf(post).publishedAt ?? post?.createdAt ?? null
}

export type OwnerState = 'PROCESSING' | 'UNDER_REVIEW' | 'REJECTED' | 'SCHEDULED' | 'PUBLISHED'

/** The creator-only status (§8). `null` for everyone else, and for a published reel. */
export function ownerStateOf(post: ViewPost | null | undefined): OwnerState | null {
  const s = String(viewerOf(post).ownerStatus?.state || '').toUpperCase()
  if (s === 'PROCESSING' || s === 'UNDER_REVIEW' || s === 'REJECTED' || s === 'SCHEDULED') return s
  if (s === 'PUBLISHED') return 'PUBLISHED'
  /* Older server: the video pipeline's own flag still tells the creator it is not ready. */
  if (post?.media?.[0]?.processing === true) return 'PROCESSING'
  return null
}

export function commentsOffOf(post: ViewPost | null | undefined): boolean {
  const p = viewerOf(post).permissions
  return p?.comments === false || post?.commentsDisabled === true || post?.allowComments === false
}

export function likeCountHiddenOf(post: ViewPost | null | undefined, isMine: boolean): boolean {
  if (isMine) return false
  return viewerOf(post).countsVisible?.likes === false || post?.hideLikeCount === true
}

/** Data saver (§5.1 P2): the rung to play instead of the adaptive master, or null to keep the master. */
export function dataSaverUrlOf(post: ViewPost | null | undefined): string | null {
  const v = viewerOf(post)
  if (v.dataSaverUrl) return v.dataSaverUrl
  const lowest = v.renditions.find(r => r.hlsUrl || r.mp4Url)
  return lowest ? (lowest.hlsUrl || lowest.mp4Url) : null
}

/** v2 permissions are real now: true only when the creator allowed it AND the viewer may see the reel. */
export function canDownloadOf(post: ViewPost | null | undefined): boolean {
  return viewerOf(post).permissions?.download === true
}
export function canRemixOf(post: ViewPost | null | undefined): boolean {
  return viewerOf(post).permissions?.remix === true
}
