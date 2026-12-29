/* =========================================================
   TanStack Query — the app's server-state client.

   Policy, in one place:
   · Retries follow the API layer's own taxonomy. A 4xx is the
     server's final answer (and http.js already ran the single
     401 refresh-and-replay), so it is NEVER retried here;
     only a dropped connection or a 5xx/transient failure is,
     twice, with backoff.
   · Focus + online managers are wired to RN (AppState and the
     platform network watch) — the web defaults listen for DOM
     events that do not exist on a phone.
   · Aborted requests are not errors: a query cancelled by an
     unmount must not flash a retry banner.
   ========================================================= */
import { AppState, type AppStateStatus, Platform } from 'react-native'
import { QueryClient, focusManager, onlineManager } from '@tanstack/react-query'
import * as Network from '@/shared/device/network'
import { isNetworkError, isTransient } from '@/shared/api/errors.js'
import { backoffDelayMs } from '@/shared/net/core/index.ts'

const RETRY_BACKOFF = { baseMs: 1000, capMs: 8000 }
const RETRY_FLOOR_MS = 250

export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false
  if ((error as any)?.name === 'AbortError') return false
  return isNetworkError(error) || isTransient(error)
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: shouldRetry,
      /* Full jitter (shared/net/core/retry.ts): a random wait up to min(8 s, 1 s · 2^attempt). Without it,
         every screen that failed together retries together — a synchronized burst at a server that is
         already struggling. The floor keeps a retry from firing in the same tick as the failure. */
      retryDelay: attempt => Math.max(RETRY_FLOOR_MS, backoffDelayMs(attempt, RETRY_BACKOFF)),
      refetchOnReconnect: true,
      /* Refetch-on-focus means "app returned to foreground" here — see
         startQueryWatch below. Per-screen opt-out with `refetchOnWindowFocus`. */
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
})

let started = false

/** Wire RN's app state and connectivity into TanStack Query. Idempotent;
 *  returns an unsubscribe. Called once from <QueryProvider/>. */
export function startQueryWatch(): () => void {
  if (started) return () => {}
  started = true

  const onAppState = (s: AppStateStatus) => {
    if (Platform.OS !== 'web') focusManager.setFocused(s === 'active')
  }
  const appSub = AppState.addEventListener('change', onAppState)

  onlineManager.setEventListener(setOnline => {
    const sub = Network.addNetworkStateListener(s => {
      setOnline(s.isInternetReachable !== false && !!s.isConnected)
    })
    return () => sub.remove()
  })

  return () => { appSub.remove(); started = false }
}
