/* =========================================================
   PostMenuSheet — the '⋯' menu shared by the feed, the detail
   screen and the media viewer.

   Author-only entries are HIDDEN, never shown-and-403'd: the
   backend's ownership guard is an error path, not a UI state,
   and offering Delete on someone else's post only teaches the
   user that the app lies.

   WHO SEES WHAT AND IN WHICH ORDER is decided in ONE place,
   lib/postActions.postMenuPlan (Edit first, the normal items,
   Delete last; guests and other people never see Edit or Delete).
   This file only maps each id to a label, an icon and a handler.
   A POST delete is optimistic with Undo (lib/postDelete);
   a COMMENT delete stays server-first (it is physical).

   The feed's own controls (why am I seeing this, not interested, show
   fewer, mute friend activity, hide) appear only where a feed passes
   `feed` — they all have real endpoints behind them now, and a detail
   screen has nothing to hide, so it simply does not offer them.
   ========================================================= */
import React from 'react'
import { useRouter } from 'expo-router'
import * as Clipboard from '@/shared/device/clipboard'
import { Share } from 'react-native'
import { api, codeOf, errorText, isNotFound } from '@/shared/api'
import { reportHref } from '@/features/moderation/components/Moderation'
import { ActionSheet, ConfirmSheet, toast } from '@/shared/ui'
import { postMenuPlan, type PostMenuItem } from '../lib/postActions'
import { usePostText } from '../hooks/usePostText'
import { deletePost } from '../lib/postDelete'

export interface PostMenuTarget {
  id: string
  author?: string
  saved?: boolean
  _author?: { full?: string; handle?: string; profileImage?: string | null } | null
  /** POST for a post row, COMMENT when the sheet is opened over a comment. */
  targetType?: 'POST' | 'COMMENT'
  /** Personalised-feed rows only: the person whose activity put this post here. */
  friend?: { id: string; name: string } | null
  /** A comment sheet reports the post it belongs to, for the report route. */
  postId?: string
  body?: string
  /** POST | REEL | …: a reel is deleted through its own route (same soft delete). */
  type?: string
  /** The server's own verdict for this viewer (owner only); absent on an older server = compare the author id. */
  canEdit?: boolean
  /** An admin takedown is never editable or deletable by its author. */
  status?: string
  /** Set on a REPLY — the top-level ancestor whose `replyCount` a delete owes
   *  a decrement to. Null/absent on a top-level comment. */
  parentCommentId?: string | null
  /** Replies that go with a top-level comment: the post counter comes down by
   *  1 + this, because the server range-deletes the whole partition. */
  replyCount?: number
}

/** The feed's own controls. Offered only where a feed asked for them — a detail
 *  screen has nothing to hide, and an affordance that does nothing is worse than none. */
export interface FeedMenuActions {
  onWhy: (t: PostMenuTarget) => void
  onNotInterested: (t: PostMenuTarget) => void
  onHide: (t: PostMenuTarget) => void
  onShowFewer: (t: PostMenuTarget) => void
  onMuteFriend?: (t: PostMenuTarget, friend: { id: string; name: string }) => void
}

export interface PostMenuSheetProps {
  /** Hide / Not interested / Show fewer / Mute friend activity / Why am I seeing this? */
  feed?: FeedMenuActions
  visible: boolean
  onClose: () => void
  post: PostMenuTarget | null
  /** The signed-in user's id — the whole basis of the author-only entries. */
  viewerId?: string | null
  onSave?: (target: PostMenuTarget) => void
  onEdit?: (target: PostMenuTarget) => void
  /** Called after a confirmed, successful delete so the caller can drop the row.
   *  The third argument is the target itself, so the caller can read
   *  `parentCommentId` / `replyCount` and settle its counters without having to
   *  find a row it has already been told to remove. */
  onDeleted?: (id: string, kind: 'POST' | 'COMMENT', target: PostMenuTarget) => void
  onReply?: (target: PostMenuTarget) => void
  onCopyText?: (target: PostMenuTarget) => void
}

export function PostMenuSheet({
  visible, onClose, post, viewerId, onSave, onEdit, onDeleted, onReply, onCopyText, feed,
}: PostMenuSheetProps) {
  const router = useRouter()
  const { t } = usePostText()
  const [confirming, setConfirming] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)

  /* ActionSheet closes BEFORE it runs the tapped action (90ms later, so the
     sheet is gone by the time a route pushes). Callers clear their target in
     onClose, so every handler here reads a latched copy instead of the prop —
     otherwise Delete would confirm against `null`. */
  const [latched, setLatched] = React.useState<PostMenuTarget | null>(post ?? null)
  if (post && post !== latched) setLatched(post)
  const target = post ?? latched

  const isComment = target?.targetType === 'COMMENT'
  const id = target?.id ?? ''

  const plan = postMenuPlan({
    subject: isComment ? 'COMMENT' : 'POST',
    viewerId,
    author: target?.author,
    canEdit: target?.canEdit,
    status: target?.status,
    feed: !!feed,
    hasFriend: !!feed?.onMuteFriend && !!target?.friend,
    canReply: !!onReply,
    canEditHere: !!onEdit,
  })

  const copyLink = async () => {
    if (!id) return
    try {
      /* shareLink is a PREVIEW read — it deliberately does not bump the
         counter, so this costs the author nothing until the link moves. */
      const info: any = await api.posts.shareLink(id)
      await Clipboard.setStringAsync(info?.shortUrl || info?.canonicalUrl || '')
      await api.posts.recordShare(id).catch(() => {})
      toast.ok('Link copied')
    } catch (e) {
      toast.error(errorText(e))
    }
  }

  const shareVia = async () => {
    if (!id) return
    try {
      const info: any = await api.posts.shareLink(id)
      const url = info?.shortUrl || info?.canonicalUrl
      if (!url) return
      const res = await Share.share({ message: url, url })
      /* Only a completed activity is a share. A dismissed OS sheet must not
         write a ledger row or notify the author. */
      if (res.action === Share.sharedAction) await api.posts.recordShare(id).catch(() => {})
    } catch (e) {
      toast.error(errorText(e))
    }
  }

  /* A POST: the sheet closes and the post leaves every list AT ONCE; the soft delete goes out behind it and the
     toast offers Undo for 10 s (lib/postDelete). A failure puts the row back in place and says so. */
  const removePost = () => {
    if (!id || deleting) return
    setDeleting(true)
    setConfirming(false)
    onDeleted?.(id, 'POST', target as PostMenuTarget)
    void deletePost(id, { reel: String(target?.type || '').toUpperCase() === 'REEL' }).finally(() => setDeleting(false))
  }

  /* A COMMENT delete is physical and range-deletes the reply partition with it, so it waits for the 204. */
  const removeComment = async () => {
    if (!id) return
    setDeleting(true)
    try {
      await api.posts.deleteComment(id)
      onDeleted?.(id, 'COMMENT', target as PostMenuTarget)
      toast.ok(t('post.commentDeleted'))
      setConfirming(false)
    } catch (e) {
      /* Already gone is the outcome that was asked for — drop the row rather
         than raise an error about a row the user wanted removed. */
      if (isNotFound(e) || codeOf(e) === 'ILLEGAL_ARGUMENT') {
        onDeleted?.(id, 'COMMENT', target as PostMenuTarget)
        setConfirming(false)
      } else {
        toast.error(errorText(e))
      }
    } finally {
      setDeleting(false)
    }
  }

  const entry = (item: PostMenuItem) => {
    switch (item) {
      case 'edit':
        return {
          label: t('post.edit'),
          icon: 'edit' as const,
          onPress: () => (onEdit && target ? onEdit(target) : router.push(`/post/${id}/edit`)),
        }
      case 'reply':
        return { label: t('post.menu.reply'), icon: 'reply' as const, onPress: () => target && onReply?.(target) }
      case 'copyText':
        return {
          label: t('post.menu.copyText'),
          icon: 'copy' as const,
          onPress: async () => {
            await Clipboard.setStringAsync(target?.body || '')
            if (target) onCopyText?.(target)
            toast.ok('Copied')
          },
        }
      case 'save':
        return { label: target?.saved ? 'Remove from saved' : 'Save', icon: 'bookmark' as const, onPress: () => target && onSave?.(target) }
      case 'copyLink':
        return { label: 'Copy link', icon: 'link' as const, onPress: copyLink }
      case 'share':
        return { label: 'Share via…', icon: 'share' as const, onPress: shareVia }
      case 'saveToCollection':
        return { label: 'Save to collection', icon: 'gallery' as const, onPress: () => router.push(`/post/${id}/save`) }
      case 'why':
        return { label: 'Why am I seeing this?', icon: 'info' as const, onPress: () => target && feed?.onWhy(target) }
      case 'notInterested':
        return { label: 'Not interested', icon: 'block' as const, onPress: () => target && feed?.onNotInterested(target) }
      case 'showFewer':
        return { label: 'Show fewer posts like this', icon: 'minus' as const, onPress: () => target && feed?.onShowFewer(target) }
      case 'muteFriend':
        return {
          label: `Mute friend activity from ${target?.friend?.name ?? ''}`,
          icon: 'people' as const,
          onPress: () => target?.friend && feed?.onMuteFriend?.(target, target.friend),
        }
      case 'hide':
        return { label: 'Hide this post', icon: 'eye' as const, onPress: () => target && feed?.onHide(target) }
      case 'report':
        /* Signed out, the report POST is a guaranteed 401 — an action the server would refuse is absent (the plan
           never lists it for a guest). */
        return {
          label: t('post.menu.report'),
          icon: 'flag' as const,
          destructive: true,
          onPress: () => router.push(reportHref({
            targetType: isComment ? 'COMMENT' : 'POST',
            targetId: id,
            authorId: target?.author ? String(target.author) : undefined,
            name: target?._author?.full || undefined,
            avatar: target?._author?.profileImage || undefined,
            snippet: target?.body || undefined,
          })),
        }
      case 'delete':
        return { label: t('post.delete'), icon: 'trash' as const, destructive: true, onPress: () => setConfirming(true) }
    }
  }

  return (
    <>
      <ActionSheet
        visible={visible && !confirming}
        onClose={onClose}
        cancelLabel={t('post.menu.cancel')}
        actions={plan.map(entry)}
      />

      <ConfirmSheet
        visible={confirming}
        onClose={() => setConfirming(false)}
        title={isComment ? t('post.commentDeleteTitle') : t('post.deleteTitle')}
        message={isComment ? t('post.commentDeleteBody') : t('post.deleteBody')}
        confirmLabel={t('post.delete')}
        cancelLabel={t('post.menu.cancel')}
        destructive
        initialFocus="cancel"
        loading={deleting && isComment}
        onConfirm={isComment ? removeComment : removePost}
      />
    </>
  )
}
