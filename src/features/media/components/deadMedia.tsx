/* =========================================================
   deadMedia — what a dead image url becomes when the file may
   simply be waiting for (or have failed) moderation.

   With the quarantine workflow on, a new upload is private until
   it is approved, so a story frame, a chat attachment or an
   avatar can fail to load for a reason the viewer can be told.
   `reviewDeadFallback` is handed to RemoteImage's `deadFallback`:
   it finds the asset in the url and renders the compact review
   tile (the owner also gets the appeal action). No asset in the
   url (an external or legacy file) → null → the usual glyph.
   ========================================================= */
import { MediaReviewNotice } from '@/features/media/components/MediaReviewNotice'
import { assetIdFromUrl } from '@/features/media/services/mediaModeration'
import React from 'react'

export function reviewDeadFallback(tone: 'surface' | 'overlay' = 'surface'): (uri: string) => React.ReactNode {
  return function renderReviewTile(uri: string) {
    const id = assetIdFromUrl(uri)
    return id ? <MediaReviewNotice assetId={id} compact tone={tone} /> : null
  }
}

/** Stable instances: RemoteImage's props must not change identity every render. */
export const reviewDeadOnSurface = reviewDeadFallback('surface')
export const reviewDeadOnOverlay = reviewDeadFallback('overlay')
