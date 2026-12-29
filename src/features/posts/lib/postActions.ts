/* =========================================================
   postActions — the ONE place that decides who sees Edit and Delete,
   and in what order a post's "⋯" menu reads (docs: post-actions BRIEF 4.1).

   Pure (no React, no '@/' imports): node --test imports it directly
   (npm run test:postactions).

   Rules, in one place so no screen re-derives them:
     - A guest (no viewer id) is never an owner, whatever the row says.
     - The server's boolean `canEdit` wins when the row carries one; else the
       author id is compared with the viewer's. An admin takedown (REMOVED)
       is never editable or deletable by its author (Y10).
     - Order: Edit first, the normal items, Delete LAST (destructive colour,
       trash icon). Everybody else gets the normal items and Report. Never
       Edit or Delete.
     - Comments: Edit + Delete for the author, Report + Copy for others.
     - Stories: Delete only for the owner, Report for others.
   ========================================================= */

export type MenuSubject = 'POST' | 'COMMENT' | 'STORY'

export type PostMenuItem =
  | 'edit' | 'reply' | 'copyText' | 'save' | 'copyLink' | 'share' | 'saveToCollection'
  | 'why' | 'notInterested' | 'showFewer' | 'muteFriend' | 'hide'
  | 'report' | 'delete'

export interface OwnerFacts {
  /** The signed-in viewer's id; null/undefined = a guest. */
  viewerId?: string | number | null
  /** The row: its author id (string) or object, and the server's own verdict when it sent one. */
  author?: unknown
  canEdit?: unknown
  status?: string | null
}

const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)
const idOf = (a: any): unknown => (a && typeof a === 'object' ? a.id : a)

/** May the viewer edit/delete this row? Guests and everybody else: never. */
export function isOwner(f: OwnerFacts): boolean {
  if (f.viewerId == null || f.viewerId === '') return false
  if (f.status === 'REMOVED') return false
  if (typeof f.canEdit === 'boolean') return f.canEdit
  return sameId(idOf(f.author), f.viewerId)
}

export interface MenuFacts extends OwnerFacts {
  subject: MenuSubject
  /** The feed's own controls (why, not interested, show fewer, hide) are offered only where a feed asked for them. */
  feed?: boolean
  /** The feed card names a friend whose activity put the post here. */
  hasFriend?: boolean
  /** A comment sheet can reply / edit only where the screen wired those. */
  canReply?: boolean
  canEditHere?: boolean
}

/** The menu, in display order, as ids. The sheet maps each id to its label, icon and handler. */
export function postMenuPlan(f: MenuFacts): PostMenuItem[] {
  const signedIn = f.viewerId != null && f.viewerId !== ''
  const owner = isOwner(f)
  const out: PostMenuItem[] = []

  if (f.subject === 'STORY') {
    if (owner) out.push('delete')
    else if (signedIn) out.push('report')
    return out
  }

  if (f.subject === 'COMMENT') {
    if (owner && f.canEditHere !== false) out.push('edit')
    if (f.canReply) out.push('reply')
    out.push('copyText')
    if (owner) out.push('delete')
    else if (signedIn) out.push('report')
    return out
  }

  /* A post. Edit first (owners only), then the normal items, Delete last. */
  if (owner) out.push('edit')
  out.push('save', 'copyLink', 'share')
  if (signedIn) out.push('saveToCollection')
  if (!owner && f.feed && signedIn) {
    out.push('why', 'notInterested', 'showFewer')
    if (f.hasFriend) out.push('muteFriend')
    out.push('hide')
  }
  if (!owner && signedIn) out.push('report')
  if (owner) out.push('delete')
  return out
}

/** The menu's last entry is Delete for an owner, and Delete appears nowhere else. */
export function deleteIsLast(plan: readonly PostMenuItem[]): boolean {
  const i = plan.indexOf('delete')
  return i === -1 || i === plan.length - 1
}
