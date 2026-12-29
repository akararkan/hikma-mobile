/* Route entry — Your activity. The v2 hub behind its flag; the old page when the flag is off. */
import React from 'react'
import { ACTIVITY_V2 } from '@/features/activity/lib/flag'
import ActivityHubScreen from '@/features/activity/screens/ActivityHubScreen'
import ActivityScreen from '@/features/activity/screens/ActivityScreen'

export default function ActivityRoute() {
  return ACTIVITY_V2 ? <ActivityHubScreen /> : <ActivityScreen />
}
