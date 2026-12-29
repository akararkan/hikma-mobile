/* =========================================================
   sheetHost — "a sheet opened over me, pause" (create-flow
   brief §4.4).

   A HOST is a screen with something that must freeze while any
   sheet is open: the story viewer (progress bars, video, audio,
   auto-advance), later a reel or a video post. The host mounts a
   `<SheetHostProvider>` and reads `paused`; every AppSheet rendered
   anywhere below it (a Modal is a separate native window but the
   same React tree, so context reaches it) acquires a token while
   it is visible and releases it when it closes. `pauseHost={false}`
   opts a sheet out.

   Tokens, not a boolean: two nested sheets (depth 2) must keep the
   host paused until BOTH are gone, and a sheet that unmounts
   without closing cleanly must not leave the story frozen.
   ========================================================= */
import React from 'react'

export interface SheetHost {
  acquire(id: string): void
  release(id: string): void
}

export const SheetHostContext = React.createContext<SheetHost | null>(null)

export function useSheetHostState(): { paused: boolean; count: number; host: SheetHost } {
  const [ids, setIds] = React.useState<readonly string[]>([])
  const host = React.useMemo<SheetHost>(() => ({
    acquire: id => setIds(cur => (cur.includes(id) ? cur : [...cur, id])),
    release: id => setIds(cur => (cur.includes(id) ? cur.filter(x => x !== id) : cur)),
  }), [])
  return { paused: ids.length > 0, count: ids.length, host }
}

/** Convenience wrapper: `<SheetHostProvider host={host}>…</SheetHostProvider>`. */
export function SheetHostProvider({ host, children }: { host: SheetHost; children: React.ReactNode }) {
  return <SheetHostContext.Provider value={host}>{children}</SheetHostContext.Provider>
}

/** Used by AppSheet: the nearest host, or null. */
export function useSheetHost(): SheetHost | null {
  return React.useContext(SheetHostContext)
}
