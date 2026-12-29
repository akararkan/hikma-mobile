/* =========================================================
   Public DTOs → the view shapes the existing cards already draw.

   The guest screens reuse the app's own PostCard and ReelCard, so a
   public post is turned into the same object the signed-in adapters
   (postFromFeedItem) build. Viewer fields are fixed here at "nobody":
   not liked, not saved, no follow state, no permissions. Relative
   media URLs (the public media proxy) become absolute through
   assetUrl, the same call every other adapter makes.
   ========================================================= */
import { adapters, assetUrl } from '@/shared/api'
import type { GuestAuthor, GuestPost } from '../types'

const typeOf = (p: GuestPost): string => {
  if (p.kind === 'reel') return 'REEL'
  const first = p.media[0]
  return first ? (first.kind === 'video' ? 'VIDEO' : 'IMAGE') : 'TEXT'
}

/** The row PostCard / ReelCard draw for a public post or reel. */
export function viewPostFrom(p: GuestPost): any {
  const video = p.media.find(m => m.kind === 'video') ?? null
  /* Same descriptor the signed-in post carries (PostResponse.media): `posterUrl` is read by mediaFromUrls, `variants.hls` by PostMedia. */
  const rich = p.media.map(m => ({
    url: m.url, type: m.kind === 'video' ? 'VIDEO' : m.kind === 'image' ? 'IMAGE' : 'OTHER',
    width: m.width, height: m.height, durationMs: m.durationMs, status: 'approved',
    posterUrl: m.posterUrl, variants: m.hlsUrl ? { hls: m.hlsUrl } : null,
  }))
  const still = p.media.find(m => m.kind === 'image') ?? null
  const row = adapters.postFromFeedItem({
    id: p.id,
    authorId: p.author.id,
    author: { id: p.author.id, fullName: p.author.displayName, username: p.author.username, profileImage: p.author.avatarUrl, verified: p.author.verified },
    postType: typeOf(p),
    textPreview: p.caption,
    /* A reel row, as the signed-in feed sends it: `videoUrl` = the progressive file, `videoHlsUrl` = the HLS master (players prefer it),
       `mediaUrl` = the cover (the poster; a photo reel has the photo itself). */
    videoUrl: p.kind === 'reel' ? (video?.url ?? null) : null,
    videoHlsUrl: p.kind === 'reel' ? (video?.hlsUrl ?? null) : null,
    mediaUrl: p.kind === 'reel' ? (video ? (video.posterUrl ?? null) : (still?.url ?? null)) : null,
    media: p.kind === 'reel' ? [] : rich,
    reactionCount: p.likeCount,
    commentCount: p.commentCount,
    createdAt: p.publishedAt,
    likedByMe: false, savedByMe: false,
  })
  return {
    ...row,
    kind: 'POST',
    durationMs: video?.durationMs ?? null,
    language: p.language,
    /* The canonical keys (the watch signal and the tag route); `_viewer.tags` holds the written names. */
    tagKeys: p.tags.map(t => t.tag),
    _viewer: {
      handle: p.author.username, displayName: p.author.displayName, verified: p.author.verified,
      followState: null, publishedAt: p.publishedAt, tags: p.tags.map(t => t.displayName), mentions: [],
      sound: null, captionTracks: [], saves: null, reposts: null, countsVisible: null, viewer: null, permissions: null,
      featuredComment: null, repostedBy: null, ownerStatus: null, remixOf: null, renditions: [], dataSaverUrl: null,
    },
  }
}

export interface PersonRow { id: string; username: string; name: string; avatar: string | null; verified: boolean }
export function personFrom(a: GuestAuthor): PersonRow {
  return { id: a.id, username: a.username, name: a.displayName, avatar: a.avatarUrl ? assetUrl(a.avatarUrl) : null, verified: a.verified }
}
