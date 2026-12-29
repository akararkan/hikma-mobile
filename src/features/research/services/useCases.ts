/* =========================================================
   Research use cases — dependency-injected, React-free.

   The gateway is the first argument, so the same function runs
   against the HTTP driver, the in-memory mock or a test double.
   They distil rules that lived in screens:

   · publish can answer 200 with the paper STILL a draft — that
     is a moderation HOLD, not a success, so it is a distinct
     outcome here and never guessed optimistically;
   · "unretract" is `publish` on the wire (there is no route);
   · save/unsave answer with the authoritative paper, so the
     counter comes from the server's answer.
   ========================================================= */
import { ApiError } from '@/shared/api/http.js'
import type { RawResearch, ResearchGateway, ResearchStatus } from '../types'

export type LifecycleAction = 'publish' | 'unpublish' | 'archive' | 'retract' | 'unretract'

export interface LifecycleResult {
  /** The status the SERVER reports after the action. */
  status: ResearchStatus
  /** publish/unretract answered 200 but the paper is still a draft: held for automated review. */
  held: boolean
  /** The raw ResearchResponse — map with `adapters.researchDetailFrom`. */
  raw: RawResearch
}

/** Run one lifecycle transition and classify the outcome. */
export async function runLifecycle(gw: ResearchGateway, id: string, action: LifecycleAction): Promise<LifecycleResult> {
  const raw = await gw[action](id)
  const status = String(raw?.status || 'DRAFT').toUpperCase() as ResearchStatus
  const goesLive = action === 'publish' || action === 'unretract'
  return { status, held: goesLive && status === 'DRAFT', raw }
}

/** Publish a paper. Resolves with `held: true` when moderation is still checking it. */
export async function publishResearch(gw: ResearchGateway, id: string): Promise<LifecycleResult> {
  return runLifecycle(gw, id, 'publish')
}

/** Everything the publish screen checks client-side before spending a request. */
export function publishBlockers(paper: { title?: string; abstractText?: string; scheduledPublishAt?: string | null }, now = Date.now()): string[] {
  const out: string[] = []
  if (!paper.title?.trim()) out.push('A title is required.')
  if (!paper.abstractText?.trim()) out.push('An abstract is required.')
  if (paper.scheduledPublishAt && Date.parse(paper.scheduledPublishAt) <= now) {
    out.push('Scheduled publish time must be in the future.')
  }
  return out
}

export interface SaveOutcome { saved: boolean; saves: number }

/** Bookmark / un-bookmark a paper; the counter is the server's. */
export async function setResearchSaved(gw: ResearchGateway, id: string, saved: boolean, collection = 'Default'): Promise<SaveOutcome> {
  const raw = saved ? await gw.save(id, collection) : await gw.unsave(id)
  return { saved: !!raw?.currentUserSaved, saves: Number(raw?.saveCount) || 0 }
}

export interface ReactOutcome { liked: boolean; reactions: number }

/** Like / un-like a paper. */
export async function setResearchLiked(gw: ResearchGateway, id: string, liked: boolean): Promise<ReactOutcome> {
  const raw = liked ? await gw.react(id) : await gw.unreact(id)
  return { liked: !!raw?.currentUserReacted, reactions: Number(raw?.reactionCount) || 0 }
}

/** Post a comment (or a reply). Trims, refuses empty text with the server's own error shape. */
export async function commentOnResearch(gw: ResearchGateway, id: string, content: string, parentId: string | null = null): Promise<RawResearch> {
  const text = content?.trim() || ''
  if (!text) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'A comment cannot be empty.', { fieldErrors: [{ field: 'content', message: 'A comment cannot be empty.' }] })
  }
  return gw.addComment(id, text, parentId)
}
