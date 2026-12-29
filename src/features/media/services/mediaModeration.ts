/* =========================================================
   Media moderation state — what the quarantine workflow says
   about a file the viewer uploaded, in the words we show.

   The server keeps every new upload PRIVATE until it is scanned
   and approved (backend docs/moderation/MODERATION_WORKFLOW.md).
   A post therefore arrives with `url: null` for media that is
   not public yet; the adapter marks it `withheld`, and this
   module turns the owner's status read into copy and behaviour.

   Never rendered: a URL the server withheld, a score, a model
   name, a category. The status endpoint carries none of them.
   ========================================================= */

export type MediaReviewStatus =
  | 'PENDING_SCAN' | 'SCANNING' | 'APPROVED' | 'REVIEW' | 'REJECTED' | 'SCAN_FAILED'

export type MediaAppealStatus = 'NONE' | 'OPEN' | 'UPHELD' | 'OVERTURNED'

export interface MediaReview {
  id: string
  status: MediaReviewStatus
  reason?: string
  /** The file's URLs currently serve to everyone. */
  public: boolean
  appeal: { status: MediaAppealStatus; canAppeal: boolean; deadline?: string }
  updatedAt?: string
}

/** What the viewer should see. `live` = nothing to show. */
export type MediaReviewState = 'live' | 'checking' | 'review' | 'restricted' | 'unavailable'

export function reviewState(r: MediaReview | null | undefined): MediaReviewState {
  if (!r) return 'checking'
  if (r.public && r.status === 'APPROVED') return 'live'
  switch (r.status) {
    case 'APPROVED': return 'live'
    case 'REVIEW': return 'review'
    case 'REJECTED': return 'restricted'
    case 'SCAN_FAILED': return 'unavailable'
    default: return 'checking'
  }
}

/** States that can still change on their own, so the owner's screen keeps asking. */
export const isMoving = (s: MediaReviewState) => s === 'checking' || s === 'review' || s === 'unavailable'

/** Back-off from first sight (ms, absolute). Checking is seconds; a human review is minutes-to-hours, so it is polled sparsely. */
export function recheckDelays(s: MediaReviewState): number[] {
  if (s === 'checking') return [2_000, 5_000, 10_000, 20_000, 40_000, 80_000, 160_000]
  if (s === 'review' || s === 'unavailable') return [30_000, 90_000, 240_000]
  return []
}

export const MEDIA_REVIEW_COPY: Record<Exclude<MediaReviewState, 'live'>, { badge: string; title: string; note: string }> = {
  checking: {
    badge: 'Checking…',
    title: 'Checking your file…',
    note: 'It stays private for a moment while we check it. This usually takes a few seconds.',
  },
  review: {
    badge: 'Under review',
    title: 'Under review',
    note: 'Someone on our team is looking at this file. It stays private until the review is finished.',
  },
  restricted: {
    badge: 'Restricted',
    title: 'This file was restricted',
    note: "It can't be shown because it may not follow our content rules. If you think this is a mistake, you can ask us to look again.",
  },
  unavailable: {
    badge: "Couldn't check yet",
    title: "We couldn't check this file yet",
    note: "It stays private while we try again. You don't need to upload it again.",
  },
}

const ASSET_IN_URL = /(?:^|\/)(?:media|images|videos)\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\//

/**
 * The media asset a stored URL points at (`/api/v1/media/media/{id}/…`, a CDN URL, a bare key), or null.
 * Stories, chat attachments and avatars carry only the URL — this is how a dead one is matched to its moderation state.
 */
export function assetIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const m = ASSET_IN_URL.exec(url)
  return m ? m[1]!.toLowerCase() : null
}

/** What a viewer who is NOT the owner sees in place of a withheld picture. No detail: it is not theirs to know. */
export const WITHHELD_PUBLIC_COPY = { badge: 'Under review', note: 'This media is being checked.' }

export const APPEAL_COPY = {
  action: 'Ask for another look',
  sheetTitle: 'Ask for another look',
  sheetNote: 'Tell us briefly why this file should be shown. A person will review it.',
  placeholder: 'For example: this is a museum photograph.',
  submit: 'Send',
  sent: 'Sent. We will look again.',
  open: 'We are looking at your request again.',
  upheld: 'We looked again and the restriction stands.',
  tooShort: 'Please write a few words.',
  failed: "We couldn't send that. Try again in a moment.",
}

export const APPEAL_MIN_CHARS = 5
export const APPEAL_MAX_CHARS = 1000

export function appealLine(r: MediaReview | null | undefined): string | null {
  const s = r?.appeal?.status
  if (s === 'OPEN') return APPEAL_COPY.open
  if (s === 'UPHELD') return APPEAL_COPY.upheld
  return null
}
