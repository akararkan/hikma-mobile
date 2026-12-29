/* Route entry — watched reels. The v2 category list behind its flag; the old watched-reels screen otherwise. */
import React from 'react'
import { ACTIVITY_V2 } from '@/features/activity/lib/flag'
import ActivityCategoryScreen from '@/features/activity/screens/ActivityCategoryScreen'
import ActivityReelsScreen from '@/features/activity/screens/ActivityReelsScreen'

export default function ActivityReelsRoute() {
  return ACTIVITY_V2 ? <ActivityCategoryScreen category="reels" /> : <ActivityReelsScreen />
}
