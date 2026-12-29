/* The app shell's single full-screen viewer (media viewer brief §5). Opened with openMediaViewer(). */
import React from 'react'
import { MediaViewer } from '@/features/media/components/MediaViewer'
import { closeMediaViewer, useMediaViewerRequest } from './mediaViewerBus'

export function MediaViewerHost() {
  const req = useMediaViewerRequest()
  if (!req) return null
  return (
    <MediaViewer
      key={req.key}
      visible
      media={req.items}
      index={req.index}
      origin={req.origin}
      canDownload={req.canDownload}
      onDownload={req.onDownload}
      onClose={closeMediaViewer}
    />
  )
}
