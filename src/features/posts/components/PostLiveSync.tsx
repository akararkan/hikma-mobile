/* =========================================================
   PostLiveSync — the app-wide ear for POST_DELETED / POST_RESTORED
   (post-actions DESIGN Y9; mounted once in the signed-in stack).

   The per-user notification stream carries them with NO text
   (`{ postId, version }`). A post deleted on another device (or by the
   cleanup consumers) therefore leaves the Home rows, the profile and
   Saved while they are on screen, and a restore puts the row back where
   it was. Same broadcast as the delete menu uses (feeds/postTombstones),
   so there is one way a post leaves a list.

   An older server sends nothing: nothing happens. Renders nothing.
   ========================================================= */
import { useNotificationEvents } from '@/shared/realtime/RealtimeContext'
import { notePostDeleted, notePostRestored } from '@/features/feeds/components/postTombstones'

export function PostLiveSync() {
  useNotificationEvents(e => {
    if (e.type !== 'post-event' || !e.postId) return
    if (e.eventType === 'POST_DELETED') notePostDeleted(e.postId)
    else if (e.eventType === 'POST_RESTORED') notePostRestored(e.postId)
  })
  return null
}
