/* Your activity v2 feature flag (brief §23 #28, edge case 47).
   On unless EXPO_PUBLIC_ACTIVITY_V2=false; off shows the old page at /activity again. The old page stays
   reachable at /activity/log either way until the owner approves removing it. */
export const ACTIVITY_V2: boolean = process.env.EXPO_PUBLIC_ACTIVITY_V2 !== 'false'
