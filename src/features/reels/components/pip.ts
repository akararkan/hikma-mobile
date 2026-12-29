/* =========================================================
   Picture in picture for the reels stage (Reels Viewer §5.1, P3).

   A card registers its VideoView while it is the ACTIVE page,
   and the More sheet / quick menu ask for PiP on whatever is
   registered. One slot, not a map: only the reel on screen can
   go into the small window.

   Requires the expo-video config plugin's
   `supportsPictureInPicture: true` (app.json already has it) —
   which means a NATIVE REBUILD of the dev client; until then
   `isPictureInPictureSupported()` is false and the menu says so.
   ========================================================= */
import { isPictureInPictureSupported, type VideoView } from 'expo-video'

let active: { postId: string; view: VideoView } | null = null

export function registerPipView(postId: string, view: VideoView | null): void {
  if (view) active = { postId, view }
  else if (active?.postId === postId) active = null
}

export function pipSupported(): boolean {
  try { return isPictureInPictureSupported() } catch { return false }
}

/** Starts PiP for `postId` when it is the registered (active) reel. Resolves false when it cannot. */
export async function startPip(postId: string): Promise<boolean> {
  if (!pipSupported() || !active || active.postId !== postId) return false
  try {
    await active.view.startPictureInPicture()
    return true
  } catch {
    return false
  }
}
