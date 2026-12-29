/* Is there a connection? Optimistic until the first answer, so the Update button is not greyed out by a slow probe. */
import React from 'react'
import * as Network from '@/shared/device/network'

export function useOnline(): boolean {
  const [online, setOnline] = React.useState(true)
  React.useEffect(() => {
    let alive = true
    const apply = (s: { isConnected?: boolean | null; isInternetReachable?: boolean | null }) => {
      if (alive) setOnline(s.isConnected !== false && s.isInternetReachable !== false)
    }
    Network.getNetworkStateAsync().then(apply).catch(() => {})
    let sub: { remove(): void } | null = null
    try { sub = Network.addNetworkStateListener(apply) } catch { sub = null }
    return () => { alive = false; sub?.remove() }
  }, [])
  return online
}
