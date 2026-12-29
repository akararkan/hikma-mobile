/* Route aliases for flows that keep their own (much larger) screens: reel recording / editing / publishing and the
   story composer. The deep links `create/reel/*` and `create/story/*` land here and continue into those flows, which
   publish through the upload queue (see services/publishQueue.runVolatile). */
import React from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'

const REEL: Record<string, string> = { record: '/reels/compose', edit: '/reels/compose/edit', details: '/reels/compose/publish' }

export function CreateReelAlias({ step }: { step: 'record' | 'edit' | 'details' }) {
  const params = useLocalSearchParams()
  return <Redirect href={{ pathname: REEL[step] as never, params: params as never }} />
}

export function CreateStoryAlias({ step: _step }: { step: 'camera' | 'edit' | 'audience' }) {
  const params = useLocalSearchParams()
  return <Redirect href={{ pathname: '/story/compose' as never, params: params as never }} />
}

export function CreatePostAlias() {
  return <Redirect href={'/create/post/pick' as never} />
}
export function CreateReelIndexAlias() { return <Redirect href={'/create/reel/record' as never} /> }
export function CreateStoryIndexAlias() { return <Redirect href={'/create/story/camera' as never} /> }

export const CreateReelRecord = () => <CreateReelAlias step="record" />
export const CreateReelEdit = () => <CreateReelAlias step="edit" />
export const CreateReelDetails = () => <CreateReelAlias step="details" />
export const CreateStoryCamera = () => <CreateStoryAlias step="camera" />
export const CreateStoryEdit = () => <CreateStoryAlias step="edit" />
export const CreateStoryAudience = () => <CreateStoryAlias step="audience" />
