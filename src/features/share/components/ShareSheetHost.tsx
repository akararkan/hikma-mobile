/* Mounted once in the signed-in layout: listens for openShare(target) and shows the ONE ShareSheet. */
import React from 'react'
import { useRouter } from 'expo-router'
import { ShareSheet } from './ShareSheet'
import { onOpenShare } from '../lib/shareBus'
import type { ShareTarget } from '../types'

export function ShareSheetHost() {
  const router = useRouter()
  const [target, setTarget] = React.useState<ShareTarget | null>(null)
  React.useEffect(() => onOpenShare(setTarget), [])
  if (!target) return null
  return (
    <ShareSheet
      visible
      target={target}
      onClose={() => setTarget(null)}
      onAddToStory={() => router.push({ pathname: '/story/compose', params: { shareType: target.type, shareId: target.id } } as never)}
    />
  )
}
