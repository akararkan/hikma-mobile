/* Route entry — /activity/manage: manage my posts, comments and likes (docs/activity-manage). `?tab=posts|comments|likes`
   opens a tab. Behind the Activity v2 flag like the hub; with it off the old page at /activity stays the only one. */
import React from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { ACTIVITY_V2 } from '@/features/activity/lib/flag'
import ActivityManageScreen from '@/features/activity/screens/ActivityManageScreen'

export default function ActivityManageRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>()
  if (!ACTIVITY_V2) return <Redirect href={'/activity' as never} />
  return <ActivityManageScreen initialTab={typeof tab === 'string' ? tab : undefined} />
}
