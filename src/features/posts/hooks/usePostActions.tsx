/* =========================================================
   usePostActions — the shared owner-menu model for every place that
   shows a post (post-actions BRIEF 4.1): the profile, Saved, tag pages,
   the grids. One call gives the screen a stable `open(post)` and the
   sheet to render once.

     const actions = usePostActions({ viewerId: user?.id, onSave, onDeleted })
     <FeedCard onMenu={actions.open} … />    {actions.sheet}

   WHO sees Edit and Delete, and the ORDER of the menu, are decided by
   lib/postActions (postMenuPlan) inside PostMenuSheet: the owner gets
   Edit first and Delete last, everybody else the normal items and
   Report, guests no author entries at all. A screen cannot get that
   wrong because it never decides it.
   ========================================================= */
import React from 'react'
import { PostMenuSheet, type PostMenuSheetProps, type PostMenuTarget } from '../components/PostMenuSheet'

export type PostActionsOptions = Omit<PostMenuSheetProps, 'visible' | 'onClose' | 'post'>

/** A feed / profile / saved row (PostView) → what the menu needs to know about it. */
export function menuTargetOf(p: any): PostMenuTarget {
  return {
    id: String(p.id),
    author: p.author,
    saved: p.saved,
    _author: p._author,
    targetType: 'POST',
    type: p.type,
    canEdit: p.canEdit,
    status: p.status,
    body: p.body,
  }
}

export function usePostActions(options: PostActionsOptions) {
  const [target, setTarget] = React.useState<PostMenuTarget | null>(null)
  const open = React.useCallback((p: any) => { if (p?.id != null) setTarget(menuTargetOf(p)) }, [])
  const close = React.useCallback(() => setTarget(null), [])
  const sheet = (
    <PostMenuSheet {...options} visible={!!target} onClose={close} post={target} />
  )
  return { open, close, sheet, target }
}
