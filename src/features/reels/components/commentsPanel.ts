/* =========================================================
   "The comments panel is open over the reels" — one bit of
   shared state (Reels Viewer §5.5 / §6: the video KEEPS
   PLAYING above the ~70% comments sheet; only the keyboard is
   allowed to take its space).

   The comments thread is a modal ROUTE (deep-linkable, Android
   back closes it), so the pager loses focus when it opens —
   which used to pause the reel. The route raises this flag
   while it is mounted, and the pager treats "blurred by the
   comments panel" as still visible.
   ========================================================= */
import React from 'react'

let open = 0
const subs = new Set<() => void>()
const emit = () => { for (const s of subs) s() }

export function markCommentsPanel(isOpen: boolean): void {
  open = Math.max(0, open + (isOpen ? 1 : -1))
  emit()
}

export function useCommentsPanelOpen(): boolean {
  return React.useSyncExternalStore(
    cb => { subs.add(cb); return () => { subs.delete(cb) } },
    () => open > 0,
    () => open > 0,
  )
}
