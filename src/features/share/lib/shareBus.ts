/* In-process bus for opening the ONE share sheet from anywhere (post, reel, profile, story …).
   Callers pass a ShareTarget; <ShareSheetHost/> (mounted once in the signed-in layout) shows the sheet. */
import type { ShareTarget } from '../types/index.ts'

type Listener = (t: ShareTarget) => void
const listeners = new Set<Listener>()
/* A request made before the host subscribed (child effects run before the layout's own — a route that opens the sheet on
   mount) is held and delivered when the host attaches, instead of being dropped. */
let pending: ShareTarget | null = null

export function openShare(target: ShareTarget): void {
  if (listeners.size === 0) { pending = target; return }
  for (const l of [...listeners]) l(target)
}

export function onOpenShare(l: Listener): () => void {
  listeners.add(l)
  if (pending) { const t = pending; pending = null; l(t) }
  return () => { listeners.delete(l) }
}

/** Test hook: forget everything. */
export function _resetShareBus(): void { listeners.clear(); pending = null }

/** Feature flag (brief §28: every phase is flagged). On by default; `EXPO_PUBLIC_SHARE_V2=off` restores the previous full-screen share. */
export const shareV2Enabled = (env: string | undefined = process.env.EXPO_PUBLIC_SHARE_V2): boolean => String(env ?? '').toLowerCase() !== 'off'
