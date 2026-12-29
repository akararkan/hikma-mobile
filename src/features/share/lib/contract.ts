/* =========================================================
   Backend contract adapters (docs/notifications/NOTIFICATIONS_SHARE_CHAT_CONTRACT.md §5) — pure.
   The wire shapes live HERE and nowhere else, so a contract change touches one file and one test.
   ========================================================= */
import type { ShareActions, ShareBlockReason } from './shareOptions.ts'
import type { LinkResolution } from './linkParse.ts'
import type { RecipientOutcome, SendResult } from './shareSend.ts'
import type { ShareSuggestion } from '../types/index.ts'

/** GET /share/options → the allowed actions. `shareable:false` ⇒ everything off with a reason. */
export function actionsFromOptions(r: any): ShareActions {
  const a = r?.allowed ?? {}
  const off = r?.shareable === false
  const reasonMap: Record<string, ShareBlockReason> = {
    NOT_APPROVED: 'NOT_APPROVED', SHARING_DISABLED: 'SHARING_OFF', NOT_VISIBLE: 'PRIVATE', BLOCKED: 'PRIVATE', REMOVED: 'NOT_APPROVED', NOT_FOUND: 'NOT_APPROVED',
  }
  return {
    chat: !off && !!a.sendInApp, story: !off && !!a.addToStory, copyLink: !off && !!a.copyLink, system: !off && !!a.systemShare,
    qr: !off && !!a.qr, save: !off && !!a.save,
    reason: off ? (reasonMap[String(r?.unavailableReason)] ?? 'NOT_APPROVED') : null,
    recipientsMustSeeIt: String(r?.reasons?.copyLink) === 'FRIENDS_ONLY',
    maxRecipients: typeof r?.maxRecipients === 'number' && r.maxRecipients > 0 ? r.maxRecipients : undefined,
  }
}

/** GET /share/suggestions → {people[], groups[]} flattened (people first, then groups). */
export function suggestionsFromResponse(r: any): ShareSuggestion[] {
  const people: ShareSuggestion[] = (r?.people ?? []).map((p: any): ShareSuggestion => ({
    recipient: { type: 'USER', id: String(p.id) }, name: String(p.fullName || p.username || ''), avatarUri: p.profileImage ?? null,
  }))
  const groups: ShareSuggestion[] = (r?.groups ?? []).map((g: any): ShareSuggestion => ({
    recipient: { type: 'GROUP', id: String(g.conversationId) }, name: String(g.title || ''), avatarUri: g.avatar ?? null, isGroup: true,
  }))
  return [...people, ...groups]
}

/** POST /share/send → per-recipient outcomes. REQUEST is a success (delivered as a message request);
 *  BLOCKED / CANNOT_VIEW / NOT_ALLOWED are silent exclusions (§26 #16); RATE_LIMITED / FAILED may be retried. */
export function resultFromSend(r: any): SendResult {
  const results: RecipientOutcome[] = (r?.results ?? []).map((x: any): RecipientOutcome => {
    const recipient = { type: x.type === 'GROUP' ? 'GROUP' as const : 'USER' as const, id: String(x.id) }
    switch (x.status) {
      case 'SENT': case 'REQUEST': return { recipient, status: 'SENT' }
      case 'BLOCKED': case 'CANNOT_VIEW': case 'NOT_ALLOWED': return { recipient, status: 'EXCLUDED', reason: x.status }
      default: return { recipient, status: 'FAILED', code: String(x.status || 'FAILED') }
    }
  })
  return { results }
}

/** GET /links/{token}. `available:false` (or a missing id) collapses to "unavailable" — no detail leaks. */
export function resolutionFromLink(r: any): LinkResolution {
  if (!r || r.available === false || !r.contentId) return { status: 'unavailable' }
  const type = String(r.contentType || 'POST').toUpperCase()
  if (type !== 'POST' && type !== 'REEL' && type !== 'PROFILE') return { status: 'unavailable' }
  /* The live answer (checked 2026-12-29) has no username field: `summary.authorUsername` is the owner of a post or reel, and only a
     PROFILE link would use it as the profile to open. */
  const named = r.username ?? r.handle ?? (type === 'PROFILE' ? r.summary?.authorUsername : null)
  const handle = typeof named === 'string' && named ? named : null
  return handle ? { status: 'ok', type, id: String(r.contentId), handle } : { status: 'ok', type, id: String(r.contentId) }
}
