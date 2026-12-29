/**
 * The "N new comments" pill (camera + sort/filter brief §6 #14). Pure, so the rule is tested without a screen.
 *
 * A live COMMENT_CREATED counts toward the pill instead of being added to the list when ALL of these hold:
 *  - the list is a sorted page list (the old oldest-first list still appends at the end);
 *  - it is someone else's comment (yours is already at the top: the send path puts it there);
 *  - the view is "All comments" (another person's comment never belongs in "Mine", and the event cannot say
 *    whether you follow its author);
 *  - the row is not already on screen.
 */
export type FreshInput = {
  eventType?: string | null
  commentId?: string | number | null
  actorId?: string | number | null
}

export type FreshContext = {
  legacy: boolean
  viewerId?: string | number | null
  scope: string
  shownIds: readonly string[]
}

export type FreshDecision = 'count' | 'skip' | 'append'

export function freshDecision(evt: FreshInput | null | undefined, ctx: FreshContext): FreshDecision {
  if (evt?.eventType !== 'COMMENT_CREATED') return 'append'          // not ours to decide: the usual handler runs
  if (ctx.legacy) return 'append'
  const id = String(evt.commentId ?? '')
  if (!id) return 'skip'
  const mine = ctx.viewerId != null && String(ctx.viewerId) !== '' && String(evt.actorId ?? '') === String(ctx.viewerId)
  if (mine || ctx.scope !== 'all' || ctx.shownIds.includes(id)) return 'skip'
  return 'count'
}
