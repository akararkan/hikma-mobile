/* =========================================================
   What the media policy needs to know, in three tiny stores:

     · the NETWORK kind (Wi-Fi / mobile data / none) — expo-network
     · who I FOLLOW — my following list, fetched once and kept;
       "people I don't follow" is what "blur unknown media" means
     · whether the open conversation is still a MESSAGE REQUEST
       (a React context set by the thread screen)

   The decision itself is the pure lib/autoDownload.decideMedia.
   ========================================================= */
import React from 'react'
import * as Network from '@/shared/device/network'
import { api } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'
import type { Network as NetKind } from '../lib/autoDownload'

/* ---------- network ---------- */

export function useNetworkKind(): NetKind {
  const [kind, setKind] = React.useState<NetKind>('wifi')   // optimistic until the first read: nothing blocks on it
  React.useEffect(() => {
    let alive = true
    const read = (s: Network.NetworkState | null | undefined) => {
      if (!alive || !s) return
      if (s.isConnected === false || s.isInternetReachable === false) setKind('none')
      else setKind(s.type === Network.NetworkStateType.CELLULAR ? 'mobile' : 'wifi')
    }
    void Network.getNetworkStateAsync().then(read).catch(() => {})
    const sub = Network.addNetworkStateListener(read)
    return () => { alive = false; sub.remove() }
  }, [])
  return kind
}

/* ---------- who I follow ---------- */

let followingIds: Set<string> | null = null
let loading: Promise<void> | null = null
const subs = new Set<() => void>()
let version = 0

async function loadFollowing(myId: string) {
  const ids = new Set<string>()
  try {
    for (let page = 0; page < 10; page++) {                           // up to 1,000 accounts — beyond that, unknown stays blurred
      const res: any = await api.users.following(myId, { page, size: 100 })
      for (const u of res?.items || []) if (u?.id) ids.add(String(u.id))
      if (!res?.hasMore) break
    }
  } catch { /* offline: leave it unset so the next mount retries */ return }
  followingIds = ids
  version++
  subs.forEach(fn => fn())
}

export function useFollowing(): { follows: (id: string | null | undefined) => boolean; ready: boolean } {
  const { user } = useAuth()
  React.useSyncExternalStore(fn => { subs.add(fn); return () => { subs.delete(fn) } }, () => version, () => version)
  React.useEffect(() => {
    if (!user?.id || followingIds || loading) return
    loading = loadFollowing(String(user.id)).finally(() => { loading = null })
  }, [user?.id])
  return { follows: id => !!id && !!followingIds?.has(String(id)), ready: !!followingIds }
}

export function resetFollowing() { followingIds = null; version++; subs.forEach(fn => fn()) }

/* ---------- message request ---------- */

const RequestCtx = React.createContext(false)
export const MessageRequestProvider = RequestCtx.Provider
export const useIsMessageRequest = () => React.useContext(RequestCtx)
