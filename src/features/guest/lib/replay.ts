/* =========================================================
   After sign-up or log-in: finish what the guest started
   (docs/guest/BRIEF.md 4.6 and AC14).

   `planReplay` (guest-core) decides; this file turns the decision
   into steps the app can run:

     like, comment_like, follow, save   PERFORMED once, safe to repeat,
                                        with an Undo for 5 seconds
     everything else                    navigate back with ?focus= and do
                                        NOTHING by itself (never a message,
                                        a report, a purchase or a comment)

   `runStep` takes the endpoints as arguments, so the rules (read the
   comment's state first, never unlike by repeating) are tested under
   Node with fakes.
   ========================================================= */
import { planReplay, parseRoute, type Intent } from '@nibras/guest-core'
import { appHrefOfCore } from './routeMap'
import type { Pending } from './intentStore'

/** True while the account is still being set up: sign-up steps and onboarding. Nothing is replayed there (recon finding 2). */
export const inSetupFlow = (pathname: string | null | undefined): boolean =>
  typeof pathname === 'string' && (pathname.startsWith('/sign-up') || pathname.startsWith('/onboarding'))

export type PerformStep =
  | { readonly type: 'like'; readonly id: string }
  | { readonly type: 'save'; readonly kind: 'reel' | 'post' | 'product'; readonly id: string }
  | { readonly type: 'follow'; readonly id: string }
  | { readonly type: 'comment_like'; readonly postId: string; readonly commentId: string }

export interface ReplayPlan {
  readonly step: PerformStep | null
  /** The in-app route to land on (null = stay where the person already is). */
  readonly href: string | null
  /** The core return path, for the one place that compares screens. */
  readonly returnTo: string
}

/** The post a comment lives on: the return path of a comment action is that post or reel. */
function postOfReturn(returnTo: string): string | null {
  const r = parseRoute(returnTo)
  if (!r) return null
  const m = /^\/(?:p|reels)\/([^/?]+)/.exec(r.path)
  return m ? decodeURIComponent(m[1]!) : null
}

function stepOf(intent: Intent, plan: ReturnType<typeof planReplay>): PerformStep | null {
  const p = plan.perform
  if (!p) return null
  switch (p.action) {
    case 'like': return { type: 'like', id: p.target.id }
    case 'follow': return p.target.kind === 'profile' ? { type: 'follow', id: p.target.id } : null     // a tag or a store has no follow endpoint in the app yet
    case 'save': return p.target.kind === 'reel' || p.target.kind === 'post' || p.target.kind === 'product' ? { type: 'save', kind: p.target.kind, id: p.target.id } : null
    case 'comment_like': {
      const postId = postOfReturn(intent.returnTo)
      return postId ? { type: 'comment_like', postId, commentId: p.target.id } : null
    }
    default: return null
  }
}

export function planFor(pending: Pending): ReplayPlan {
  if (pending.kind === 'return') return { step: null, href: appHrefOfCore(pending.returnTo), returnTo: pending.returnTo }
  const plan = planReplay(pending.intent)
  return { step: stepOf(pending.intent, plan), href: appHrefOfCore(plan.navigate), returnTo: plan.navigate }
}

/** The signed-in endpoints a step may call. */
export interface ReplayDeps {
  like(id: string): Promise<void>
  unlike(id: string): Promise<void>
  save(kind: 'reel' | 'post' | 'product', id: string): Promise<void>
  unsave(kind: 'reel' | 'post' | 'product', id: string): Promise<void>
  follow(userId: string): Promise<void>
  unfollow(userId: string): Promise<void>
  /** true / false = the comment is / is not liked by me now; null = it could not be found (then nothing is toggled). */
  commentLiked(postId: string, commentId: string): Promise<boolean | null>
  /** The endpoint is a TOGGLE: call it only after commentLiked said what the state is. */
  toggleCommentLike(postId: string, commentId: string): Promise<void>
}

export type StepResult =
  | { readonly done: true; readonly label: 'replay.like' | 'replay.comment_like' | 'replay.follow' | 'replay.save'; readonly undo: () => Promise<void> }
  | { readonly done: false }

/** Perform one step. Never throws: a failure is `{ done: false }` and the screen says so once. */
export async function runStep(step: PerformStep, d: ReplayDeps): Promise<StepResult> {
  try {
    switch (step.type) {
      case 'like': await d.like(step.id); return { done: true, label: 'replay.like', undo: () => d.unlike(step.id) }
      case 'follow': await d.follow(step.id); return { done: true, label: 'replay.follow', undo: () => d.unfollow(step.id) }
      case 'save': await d.save(step.kind, step.id); return { done: true, label: 'replay.save', undo: () => d.unsave(step.kind, step.id) }
      case 'comment_like': {
        const was = await d.commentLiked(step.postId, step.commentId)
        if (was === null) return { done: false }
        if (!was) await d.toggleCommentLike(step.postId, step.commentId)          // already liked: nothing to do, and never unlike by repeating
        return { done: true, label: 'replay.comment_like', undo: async () => { if (!was) await d.toggleCommentLike(step.postId, step.commentId) } }
      }
    }
  } catch {
    return { done: false }
  }
}
