/* =========================================================
   The guest side of each route that has two screens
   (shared/session/guestBranch): they read the route's own
   parameters and hand them to the public views.
   ========================================================= */
import React from 'react'
import { useLocalSearchParams } from 'expo-router'
import { GuestCommentsPanel } from './GuestCommentsPanel'
import { GuestExploreView } from './GuestExploreView'
import { GuestHomeView } from './GuestHomeView'
import { GuestPostView } from './GuestPostView'
import { GuestProfileView } from './GuestProfileView'
import { GuestReelsView } from './GuestReelsView'
import { GuestTagView } from './GuestTagView'

const first = (v: string | string[] | undefined): string | null => {
  const s = Array.isArray(v) ? v[0] : v
  return typeof s === 'string' && s.length > 0 ? s : null
}

export const GuestReelsTab = () => <GuestReelsView inTabs />
export const GuestHomeRoute = () => <GuestHomeView />
export const GuestExploreRoute = () => <GuestExploreView />

export function GuestReelRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  return <GuestReelsView seedId={first(id)} />
}
export function GuestCommentsRoute() {
  const { postId } = useLocalSearchParams<{ postId?: string }>()
  return <GuestCommentsPanel postId={first(postId)} />
}
export function GuestPostRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  return <GuestPostView id={first(id)} />
}
export function GuestProfileRoute() {
  const { handle } = useLocalSearchParams<{ handle?: string }>()
  return <GuestProfileView username={first(handle)?.replace(/^@/, '') ?? null} />
}
export function GuestTagRoute() {
  const { tag } = useLocalSearchParams<{ tag?: string }>()
  return <GuestTagView tag={first(tag)} />
}
