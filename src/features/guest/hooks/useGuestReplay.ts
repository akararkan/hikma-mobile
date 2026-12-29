/* =========================================================
   useGuestReplay: finish what the guest started, once
   (docs/guest/BRIEF.md 4.6, AC14).

   Mounted by (app)/_layout, which stays mounted under sign-up and
   sign-in. It waits until the person is signed in AND out of
   sign-up and onboarding (recon finding 2: a like must never fire
   mid-onboarding), then:

     1. reads the stored intent as hostile input (expired, edited,
        foreign: ignored);
     2. the screen they were on was already shown by the hand-over
        (resolvePostAuthRoute, with ?focus= for the control to open,
        which nothing activates by itself);
     3. like / comment-like / follow / save only: calls the normal
        signed-in endpoint and shows a toast with Undo for 5 seconds.

   Everything else (comment, message, share, report, buy, story,
   create) only navigates. Nothing is ever sent for the person.
   ========================================================= */
import React from 'react'
import { usePathname } from 'expo-router'
import { api } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'
import { showToast } from '@/shared/ui'
import { forgetGuestId, intentStore } from '../lib/deviceStores'
import { inSetupFlow, planFor, runStep, type ReplayDeps } from '../lib/replay'
import { gt, guestLang } from '../lib/strings'
import { useGuestText } from '../lib/useGuestText'

const UNDO_MS = 5000

/** The signed-in endpoints the four performed actions use. */
export const replayDeps: ReplayDeps = {
  like: async id => { await api.feed.like(id) },
  unlike: async id => { await api.feed.unlike(id) },
  save: async (kind, id) => {
    if (kind === 'reel') { await api.reels.setSave(id, true); return }
    const row: any = await api.posts.get(id)                          // a failed read throws: nothing is toggled blind
    if (!row.saved) await api.posts.toggleSave(id)            // the endpoint is a toggle: read the state first, only ever turn it ON
  },
  unsave: async (kind, id) => {
    if (kind === 'reel') { await api.reels.setSave(id, false); return }
    await api.posts.unsave(id)
  },
  follow: async userId => { await api.users.follow(userId) },
  unfollow: async userId => { await api.users.unfollow(userId) },
  commentLiked: async (postId, commentId) => {
    const rows: any[] = await api.posts.comments(postId, { pageSize: 50 })
    const hit = rows.find(r => String(r.id) === commentId)
    return hit ? !!hit.liked : null
  },
  toggleCommentLike: async (postId, commentId) => { await api.posts.toggleCommentReaction(postId, commentId) },
}

export function useGuestReplay(): void {
  const { ready, signedIn, user } = useAuth()
  const pathname = usePathname()
  const { lang } = useGuestText()
  const handled = React.useRef(false)

  React.useEffect(() => {
    if (ready && !signedIn) { handled.current = false; return }
    if (!ready || !user?.id || handled.current) return
    if (inSetupFlow(pathname)) return
    handled.current = true
    forgetGuestId()                                    // a member carries no guest id
    const pending = intentStore.read()
    intentStore.clear()
    if (!pending) return
    const plan = planFor(pending)
    if (!plan.step) return
    void (async () => {
      const r = await runStep(plan.step!, replayDeps)
      if (!r.done) { showToast(gt(guestLang(lang), 'replay.failed'), 'warn'); return }
      showToast(gt(guestLang(lang), r.label), 'ok', {
        duration: UNDO_MS,
        action: { label: gt(guestLang(lang), 'replay.undo'), onPress: () => { void r.undo().catch(() => {}) } },
      })
    })()
  }, [ready, signedIn, user?.id, pathname, lang])
}
