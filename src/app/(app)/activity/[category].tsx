/* Route entry — /activity/<category>. A category that is not released (or the flag off) opens the hub (edge case 46). */
import React from 'react'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { ACTIVITY_V2 } from '@/features/activity/lib/flag'
import { isActivityCategory } from '@/features/activity/services/v2'
import ActivityCategoryScreen from '@/features/activity/screens/ActivityCategoryScreen'

export default function ActivityCategoryRoute() {
  const { category } = useLocalSearchParams<{ category: string }>()
  if (!ACTIVITY_V2 || !isActivityCategory(category)) return <Redirect href={'/activity' as never} />
  return <ActivityCategoryScreen key={category} category={category} />
}
