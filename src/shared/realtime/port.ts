/* =========================================================
   Realtime port.

   The app consumes server-pushed events through `RealtimeDriver`.
   The shipped driver is Server-Sent Events (./realtime.js,
   multiplexed per entity, with heartbeat watchdog and replay for
   late joiners) — that is what the backend speaks. A different
   transport (e.g. STOMP over WebSocket) is one more
   implementation of this interface plus a `setRealtimeDriver`
   call in src/composition; no screen changes.
   ========================================================= */

export type RealtimeDomain = 'posts' | 'questions' | 'researches'

export interface RealtimeHandlers {
  onEvent?: (evt: any) => void
  onConnected?: (data: any) => void
  onError?: (e: unknown) => void
  [handler: string]: ((arg: any) => void) | undefined
}

export interface RealtimeDriver {
  /** Subscribe to one entity's stream. Returns an unsubscribe. */
  openStream(domain: RealtimeDomain, id: string | null | undefined, handlers?: RealtimeHandlers): () => void
}
