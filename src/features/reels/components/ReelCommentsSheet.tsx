/* =========================================================
   Reel comments.

   Three contracts drive almost every line here:

   1. PAGING. The last row's `createdAt` IS the cursor —
      `commentFrom` carries it, so both pages go through
      api.posts.comments.
   2. DEPTH. The server caps threads at one level: replying to
      a reply produces a SIBLING whose parentCommentId is the
      top-level ancestor. So the UI must never draw a third
      level, and a reply inserts under the ancestor rather than
      under the row that was tapped.
   3. MODERATION. A refusal keeps the draft, shows the server's
      sentence verbatim and offers NO retry — resubmitting the
      identical text can only fail the identical way.

   The comment menu is deliberately the SAME vocabulary, order
   and copy as the post surfaces (components/post/PostMenuSheet):
   Reply · Copy text · Edit comment · Report · Delete comment,
   author-only entries hidden rather than shown-and-403'd,
   Report absent on your own rows and while signed out, and the
   delete behind the one confirm wording the whole app uses.
   ========================================================= */
import React from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Clipboard from '@/shared/device/clipboard'
import { api, codeOf, errorText, isNotFound } from '@/shared/api'
import { reportHref } from '@/features/moderation/components/Moderation'
import { useAuth } from '@/shared/session/AuthContext'
import { requireAccount } from '@/shared/session/gatePort'
import { useEvent } from '@/shared/hooks/useAsync'
import { useCooldown } from '@/shared/hooks/useCooldown'
import { useRealtime } from '@/shared/realtime/useRealtime'
import { isBlocked, moderationText } from '@/features/moderation/services/moderationLabels'
import { LimitedText, useModeratedSubmit, useWriteNotices } from '@/features/textmod'
import { setback, shape, space } from '@/shared/theme/tokens'
import { useTheme } from '@/shared/theme/ThemeProvider'
import {
  ActionSheet, Avatar, Button, ConfirmSheet, Icon, NumericText, Skeleton, Text, Touchable,
  fireHaptic, formatCount, toast, useSheetState,
} from '@/shared/ui'
import { STAGE } from '@/features/reels/components/skin'
import { reelTelemetry } from '@/features/reels/components/reelEvents'
import type { ViewComment } from '@/features/reels/components/types'
import { REEL_ERRORS, reelErrorText, reelText } from '@/features/reels/lib/viewerStrings'
import { canEditComment, viewerLang } from '@/features/reels/lib/viewerText'
import { serverNow } from '@/shared/lib/serverClock'
import { opensWithMention, withReplyMention, withoutReplyMention } from '@/shared/lib/replyMention'

const PAGE = 20

/* Module scope. FlashList's ViewHolder memo compares renderItem and its
   siblings BY IDENTITY, so anything rebuilt in the component body re-renders
   every mounted row on every keystroke in the composer below. */
const keyExtractor = (row: ViewComment) => String(row.id)

export interface ReelCommentsSheetProps {
  postId: string
  initialCount?: number
  onCountChange?: (n: number) => void
  onClose: () => void
  /** The creator turned comments off (§7.1): the list stays readable, the composer explains. */
  commentsOff?: boolean
}

/** Reels Viewer §7.1: composer length limit. */
const MAX_COMMENT = 500
type CommentSort = 'top' | 'newest'

/* Which comments API this server speaks: the reel endpoint (contract §2 — cursor
   paging, pinned + featured rows, commentsEnabled, creator pin / delete) or, on
   an older server that 404 / 405s it, the post endpoints this sheet always used. */
type CommentsApi = 'reel' | 'post' | null
const isOld = (e: any) => e?.status === 404 || e?.status === 405 || e?.httpStatus === 404 || e?.httpStatus === 405

/* A pinned row leads the list; then the server's own order. */
function pinFirst(list: ViewComment[]): ViewComment[] {
  const i = list.findIndex(r => r.pinned)
  if (i <= 0) return list
  return [list[i], ...list.slice(0, i), ...list.slice(i + 1)]
}

export function ReelCommentsSheet({ postId, initialCount, onCountChange, onClose, commentsOff }: ReelCommentsSheetProps) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { user, signedIn } = useAuth()
  const lang = viewerLang(t.language)
  const S = reelText(lang)

  const [rows, setRows] = React.useState<ViewComment[]>([])
  const [replies, setReplies] = React.useState<Record<string, ViewComment[]>>({})
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [loading, setLoading] = React.useState(true)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [error, setError] = React.useState<any>(null)
  const [done, setDone] = React.useState(false)
  const [count, setCount] = React.useState(initialCount ?? 0)
  /* Comment row ids already reported to the engine — see the submit path. */
  const signalled = React.useRef(new Set<string>())

  const [draft, setDraft] = React.useState('')
  const [replyTo, setReplyTo] = React.useState<{ id: string; handle: string; ancestor: string } | null>(null)
  /* Edit reuses the composer: the draft becomes the comment's body and send
     PATCHes instead of POSTing. Author-only (engagement.md §3.5). */
  const [editing, setEditing] = React.useState<ViewComment | null>(null)
  const [sending, setSending] = React.useState(false)
  const [blocked, setBlocked] = React.useState<string | null>(null)
  /* Text moderation v2: check on Send (700 ms, fail open), nudge once, then the write decides again. */
  const mod = useModeratedSubmit()
  const notices = useWriteNotices()
  /* useCooldown is JS, so its tuple infers as (number | fn)[] — the cast is
     what keeps the countdown a number at every call site. */
  const [cooldown, startCooldown] = useCooldown() as [number, (e: any) => boolean]

  const cursor = React.useRef<string | null>(null)
  /* Top = the server's relevance order (featured / friends first); Newest =
     reverse-chronological. Both page by offset (rows already shown). */
  const [sort, setSort] = React.useState<CommentSort>('top')
  const offset = React.useRef(0)
  const menu = useSheetState<ViewComment>()
  const confirmDelete = useSheetState<ViewComment>()
  const [deleting, setDeleting] = React.useState(false)

  /* The API in use: a ref for the async paths, mirrored into state for render. */
  const apiRef = React.useRef<CommentsApi>(null)
  const [apiMode, setApiModeState] = React.useState<CommentsApi>(null)
  const setApiMode = React.useCallback((m: CommentsApi) => { apiRef.current = m; setApiModeState(m) }, [])
  const reelCursor = React.useRef<string | null>(null)
  /* The server's commentsEnabled (the route's `off` flag is only the card's last word). */
  const [serverOff, setServerOff] = React.useState(false)
  const [ownerId, setOwnerId] = React.useState<string | null>(null)
  const isCreator = !!user?.id && !!ownerId && String(ownerId) === String(user.id)
  /* One idempotency key per draft, so a retried send of the same text is one comment. */
  const idem = React.useRef<{ text: string; key: string } | null>(null)
  const keyFor = (text: string) => {
    if (idem.current?.text !== text) idem.current = { text, key: `${postId}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}` }
    return idem.current.key
  }

  React.useEffect(() => { onCountChange?.(count) }, [count])   // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- reads ------------------------------------------------------------ */

  /* One page from whichever API the server speaks; the reel endpoint first. */
  const fetchPage = React.useCallback(async (first: boolean): Promise<{ list: ViewComment[]; end: boolean }> => {
    if (apiRef.current !== 'post') {
      try {
        const page = await api.reels.comments(postId, { sort, cursor: first ? null : reelCursor.current, limit: PAGE })
        setApiMode('reel')
        reelCursor.current = page.nextCursor
        setServerOff(!page.commentsEnabled)
        if (first && page.count != null) setCount(page.count)
        return { list: page.items as ViewComment[], end: !page.nextCursor }
      } catch (e) {
        if (!isOld(e)) throw e
        setApiMode('post')
      }
    }
    const list = (await api.posts.comments(postId, {
      pageSize: PAGE, sort: sort === 'top' ? 'relevant' : 'newest', offset: first ? 0 : offset.current,
    })) as ViewComment[]
    return { list: list ?? [], end: !list?.length || list.length < PAGE }
  }, [postId, sort, setApiMode])

  const loadFirst = React.useCallback(async () => {
    if (!postId) return
    setLoading(true)
    setError(null)
    try {
      const { list, end } = await fetchPage(true)
      setRows(pinFirst(list))
      offset.current = list.length
      cursor.current = list.length ? list[list.length - 1]?.createdAt ?? null : null
      setDone(end)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [postId, fetchPage])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- starts an async request when its inputs change; the synchronous write is that request's loading flag
  React.useEffect(() => { void loadFirst() }, [loadFirst])

  /* The count is a post-level counter, so it comes from the post rather than
     from however many rows happen to be loaded. */
  React.useEffect(() => {
    if (!postId) return
    api.posts.get(postId).then((p: any) => {
      /* The creator may pin and delete any comment on their own reel. */
      setOwnerId(p?.author ? String(p.author) : null)
      if (initialCount == null) setCount(p?.comments ?? 0)
    }).catch(() => {})
  }, [postId, initialCount])

  const loadMore = React.useCallback(async () => {
    if (loading || loadingMore || done) return
    setLoadingMore(true)
    try {
      const { list, end } = await fetchPage(false)
      offset.current += list.length
      setRows(prev => {
        const seen = new Set(prev.map(r => r.id))
        return [...prev, ...list.filter(r => !seen.has(r.id))]
      })
      cursor.current = list.length ? list[list.length - 1]?.createdAt ?? null : null
      setDone(end)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingMore(false)
    }
  }, [loading, loadingMore, done, fetchPage])

  const openReplies = React.useCallback(async (parent: ViewComment) => {
    setExpanded(e => ({ ...e, [parent.id]: !e[parent.id] }))
    if (replies[parent.id]) return
    try {
      const list = await api.posts.replies(parent.id, { pageSize: PAGE })
      setReplies(r => ({ ...r, [parent.id]: list as ViewComment[] }))
    } catch (e) {
      toast.error(errorText(e))
    }
  }, [replies])

  /* ---- realtime ----------------------------------------------------------
     The pager already holds a channel for this post and openStream shares one
     per (domain, id) — so subscribing here reuses that socket rather than
     spending one of the five the user is allowed. */
  useRealtime('posts', postId, {
    onEvent: (evt: any) => {
      switch (evt?.eventType) {
        case 'COMMENT_CREATED':
          setCount(c => c + 1)
          break
        case 'REPLY_CREATED':
          setCount(c => c + 1)
          /* Inverse of the COMMENT_DELETED decrement below — a create that
             bumps a counter its matching delete does not restore is how the
             'View N replies' label drifts away from the list it labels. */
          if (evt.parentCommentId) {
            const anchor = String(evt.parentCommentId)
            setRows(prev => prev.map(r => (r.id === anchor ? { ...r, replyCount: r.replyCount + 1 } : r)))
          }
          break
        case 'COMMENT_DELETED': {
          if (!evt.commentId) break
          const cid = String(evt.commentId)
          /* A top-level delete range-deletes the whole reply partition, so the
             post counter falls by 1 + replyCount — the frame carries neither,
             so the local row is the only source for the remainder. A reply is
             a plain −1, but it owes its ancestor a replyCount. */
          const parentId = evt.parentCommentId ? String(evt.parentCommentId) : null
          /* useRealtime re-latches its handlers every render, so `rows` here is
             the committed list — read the row BEFORE the filter below drops it,
             because its replyCount is the only source for the extra decrement
             the frame does not carry. */
          const removed = rows.find(r => r.id === cid)
          const drop = parentId ? 1 : 1 + (removed?.replyCount || 0)
          setCount(c => Math.max(0, c - drop))
          setRows(prev => prev
            .filter(r => r.id !== cid)
            .map(r => (parentId && r.id === parentId ? { ...r, replyCount: Math.max(0, r.replyCount - 1) } : r)))
          setReplies(r => {
            const next: Record<string, ViewComment[]> = {}
            for (const [k, v] of Object.entries(r)) {
              /* Drop the partition itself when its owner goes. */
              if (k === cid) continue
              next[k] = v.filter(x => x.id !== cid)
            }
            return next
          })
          break
        }
        case 'COMMENT_EDITED': {
          if (!evt.commentId) break
          const cid = String(evt.commentId)
          const patch = (c: ViewComment) => (c.id === cid ? { ...c, body: evt.textContent ?? c.body, edited: true } : c)
          setRows(prev => prev.map(patch))
          setReplies(r => {
            const next: Record<string, ViewComment[]> = {}
            for (const [k, v] of Object.entries(r)) next[k] = v.map(patch)
            return next
          })
          break
        }
        default:
          break
      }
    },
    onConnected: () => {
      api.posts.get(postId).then((p: any) => setCount(p?.comments ?? 0)).catch(() => {})
    },
  })

  /* ---- writes ----------------------------------------------------------- */

  const send = React.useCallback(async (): Promise<boolean> => {
    const text = draft.trim()
    if (!text || sending || cooldown > 0) return false
    setSending(true)
    setBlocked(null)
    notices.clear()

    if (editing) {
      /* PATCH answers 204 — the sheet's own copy is the source of truth. */
      try {
        let viaReel = false
        let res: unknown = null
        if (apiRef.current === 'reel') {
          try { res = await api.reels.editComment(postId, editing.id, text); viaReel = true } catch (e) { if (!isOld(e)) throw e }
        }
        if (!viaReel) res = await api.posts.editComment(editing.id, text)
        /* Held for review: the old words stay, the person is told, nothing shows the new text as live. */
        if (notices.noteHeld(res)) {
          setRows(prev => prev.map(c => (c.id === editing.id ? { ...c, held: true } as ViewComment : c)))
          setDraft('')
          setEditing(null)
          return true
        }
        const patch = (c: ViewComment) => (c.id === editing.id ? { ...c, body: text, edited: true } : c)
        setRows(prev => prev.map(patch))
        setReplies(r => {
          const next: Record<string, ViewComment[]> = {}
          for (const [k, v] of Object.entries(r)) next[k] = v.map(patch)
          return next
        })
        setDraft('')
        setEditing(null)
        fireHaptic('success')
        return true
      } catch (e: any) {
        if (isBlocked(e)) { setBlocked(moderationText(e)); notices.noteError(e) }
        else if (REEL_ERRORS[String(codeOf(e) || '')]) toast.error(reelErrorText(e, lang, errorText(e)))
        else if (codeOf(e) === 'ILLEGAL_ARGUMENT') {
          /* Deleted while the edit was being typed — drop the ghost row. */
          setRows(prev => prev.filter(x => x.id !== editing.id))
          setReplies(r => {
            const next: Record<string, ViewComment[]> = {}
            for (const [k, v] of Object.entries(r)) next[k] = v.filter(x => x.id !== editing.id)
            return next
          })
          setDraft('')
          setEditing(null)
          toast.error(errorText(e))
        } else if (!startCooldown(e)) toast.error(errorText(e))
        return false
      } finally {
        setSending(false)
      }
    }

    try {
      let created: any = null
      if (apiRef.current !== 'post') {
        try {
          created = await api.reels.addComment(postId, replyTo ? { text, replyTo: replyTo.id } : { text }, keyFor(text))
        } catch (e) {
          if (!isOld(e)) throw e
          setApiMode('post')
        }
      }
      if (!created) {
        created = replyTo
          ? await api.posts.addReply(replyTo.id, { text })
          : await api.posts.addComment(postId, { text })
      }
      idem.current = null

      /* HELD (text moderation v2): saved for review, not published. No row, no count; the author is told. */
      if (created?.held) {
        setDraft('')
        setReplyTo(null)
        notices.noteHeld(created)
        return true
      }

      const row = created as ViewComment
      if (replyTo) {
        /* The response's parentCommentId is the TOP-LEVEL ancestor, which is
           where the row belongs — not under the reply that was tapped. */
        const ancestor = row.parentCommentId || replyTo.ancestor
        setReplies(r => {
          const list = r[ancestor] ?? []
          return list.some(x => x.id === row.id) ? r : { ...r, [ancestor]: [...list, row] }
        })
        setExpanded(e => ({ ...e, [ancestor]: true }))
        setRows(prev => prev.map(x => (x.id === ancestor ? { ...x, replyCount: x.replyCount + 1 } : x)))
      } else {
        /* A 3s server-side duplicate guard returns the EXISTING row, so a
           double-send must dedupe on id rather than draw two bubbles. */
        setRows(prev => (prev.some(x => x.id === row.id) ? prev : [...prev, row]))
      }
      setCount(c => c + 1)
      setDraft('')
      setReplyTo(null)
      fireHaptic('success')
      /* A comment is the strongest engagement signal the engine hears. The
         3s server-side duplicate guard hands back the EXISTING row on a
         double-send, so one row id is one signal. */
      if (row?.id && !signalled.current.has(row.id)) {
        signalled.current.add(row.id)
        reelTelemetry.interaction(postId, 'comment')
      }
      return true
    } catch (e: any) {
      if (isBlocked(e)) {
        /* No decoration, no retry button: a precise error is a working oracle for probing the classifier. */
        setBlocked(moderationText(e))
        notices.noteError(e)
      } else if (REEL_ERRORS[String(codeOf(e) || '')]) {
        /* Comments turned off mid-draft, restricted words, too long: the
           creator's rule, localized by code. COMMENTS_OFF also locks the composer. */
        if (codeOf(e) === 'COMMENTS_OFF') setServerOff(true)
        toast.error(reelErrorText(e, lang, errorText(e)))
      } else if (startCooldown(e)) {
        /* the countdown owns the button now */
      } else if (codeOf(e) === 'ILLEGAL_ARGUMENT') {
        toast.warn(errorText(e))
        setReplyTo(null)
        void loadFirst()
      } else {
        toast.error(errorText(e))
      }
      return false
    } finally {
      setSending(false)
    }
  }, [draft, sending, cooldown, replyTo, editing, postId, startCooldown, loadFirst, lang, setApiMode])   // eslint-disable-line react-hooks/exhaustive-deps -- keyFor reads only refs

  const toggleLike = React.useCallback(async (comment: ViewComment, parentId?: string) => {
    if (!requireAccount('comment_like', { kind: 'comment', id: String(comment.id) })) return
    const apply = (fn: (c: ViewComment) => ViewComment) => {
      if (parentId) setReplies(r => ({ ...r, [parentId]: (r[parentId] ?? []).map(c => (c.id === comment.id ? fn(c) : c)) }))
      else setRows(prev => prev.map(c => (c.id === comment.id ? fn(c) : c)))
    }
    apply(c => ({ ...c, liked: !c.liked, likes: Math.max(0, c.likes + (c.liked ? -1 : 1)) }))
    try {
      const res: any = await api.posts.toggleCommentReaction(postId, comment.id)
      apply(c => ({ ...c, liked: !!res?.liked }))
    } catch (e) {
      apply(c => ({ ...c, liked: comment.liked, likes: comment.likes }))
      toast.error(errorText(e))
    }
  }, [postId, signedIn, router])

  /* NOT optimistic, and deliberately so. deleteComment physically removes the
     row and range-deletes its whole reply partition in one tombstone — there is
     no undo, and a rollback would have to resurrect replies this component no
     longer holds. So: await the 204 with the confirm button in `loading`, then
     mutate. A failure mutates nothing and says only what the server said. */
  const removeComment = React.useCallback(async (comment: ViewComment) => {
    if (deleting) return
    setDeleting(true)

    const dropLocally = () => {
      const parentId = comment.parentCommentId ? String(comment.parentCommentId) : null
      /* engagement.md §3.6 / realtime.md §3: a top-level delete takes its
         replies with it, so the post counter falls by 1 + replyCount. A reply
         is −1 and owes its ancestor a replyCount. */
      const drop = parentId ? 1 : 1 + (comment.replyCount || 0)
      setCount(c => Math.max(0, c - drop))
      setRows(prev => prev
        .filter(x => x.id !== comment.id)
        .map(x => (parentId && x.id === parentId ? { ...x, replyCount: Math.max(0, x.replyCount - 1) } : x)))
      setReplies(r => {
        const next: Record<string, ViewComment[]> = {}
        for (const [k, v] of Object.entries(r)) {
          if (k === comment.id) continue   // the partition dies with its owner
          next[k] = v.filter(x => x.id !== comment.id)
        }
        return next
      })
      setExpanded(e => {
        if (!(comment.id in e)) return e
        const { [comment.id]: _drop, ...rest } = e
        return rest
      })
      /* An edit staged against a row that no longer exists can only 400. */
      if (editing?.id === comment.id) { setEditing(null); setDraft('') }
      confirmDelete.close()
    }

    try {
      let viaReel = false
      if (apiRef.current === 'reel') {
        try { await api.reels.deleteComment(postId, comment.id); viaReel = true } catch (e) { if (!isOld(e)) throw e }
      }
      if (!viaReel) await api.posts.deleteComment(comment.id)
      dropLocally()
      toast.ok('Comment deleted')
    } catch (e) {
      /* Already gone — that is the outcome the user asked for, so drop the row
         rather than raise an error about a row they wanted removed. */
      if (isNotFound(e) || codeOf(e) === 'ILLEGAL_ARGUMENT') dropLocally()
      else toast.error(errorText(e))
    } finally {
      setDeleting(false)
    }
  }, [deleting, editing, confirmDelete, postId])

  /* Creator-only (contract §2): one pinned comment per reel; it leads the list. */
  const togglePin = React.useCallback(async (comment: ViewComment) => {
    const next = !comment.pinned
    try {
      await api.reels.setCommentPinned(postId, comment.id, next)
      setRows(prev => {
        const updated = prev.map(r => ({ ...r, pinned: r.id === comment.id ? next : (next ? false : !!r.pinned) }))
        return next ? pinFirst(updated) : updated
      })
      toast.ok(next ? S.commentPinned : S.commentUnpinned)
    } catch (e) {
      toast.error(reelErrorText(e, lang, errorText(e)))
    }
  }, [postId, S, lang])

  /* ---- render -----------------------------------------------------------

     Every handler a row is given is identity-stable and comment-taking, and a
     reply carries its ancestor as a scalar `parentId` — so ONE function serves
     every row at both levels and CommentRow's React.memo actually hits. The
     alternative (a closure per row) rebuilt five callbacks per comment on every
     keystroke in the composer. */

  const likeRow = useEvent((c: ViewComment, parentId?: string) => { void toggleLike(c, parentId) })
  /* Reply goes to the comment actually tapped (the server files it under the thread's first comment and tells
     the tapped comment's author), and the draft starts with their "@username " (shared/lib/replyMention). The
     row lands under `ancestor`, never a third level. */
  const beginReply = (c: ViewComment, ancestor: string) => {
    setDraft(d => withReplyMention(d, c._author.handle, replyTo?.handle).slice(0, MAX_COMMENT))
    setReplyTo({ id: c.id, handle: c._author.handle, ancestor })
  }
  const cancelReply = () => {
    setDraft(d => withoutReplyMention(d, replyTo?.handle))
    setReplyTo(null)
  }
  const replyToRow = useEvent((c: ViewComment, parentId?: string) => {
    beginReply(c, parentId ?? c.id)
  })
  const menuRow = useEvent((c: ViewComment) => menu.open(c))
  const authorRow = useEvent((c: ViewComment) => router.push(`/u/${c.author}`))
  const tagRow = useEvent((tag: string) => router.push(`/tags/${encodeURIComponent(tag)}`))
  const expandRow = useEvent((c: ViewComment) => { void openReplies(c) })

  const myId = user?.id
  /* Identity moves exactly when something a row renders moves — never on a
     keystroke, a cooldown tick or a count frame. */
  const extraData = React.useMemo(() => ({ expanded, replies }), [expanded, replies])
  const renderItem = React.useCallback(({ item }: { item: ViewComment }) => (
    <View>
      <CommentRow
        comment={item}
        mine={item.author === myId}
        onLike={likeRow}
        onReply={replyToRow}
        onMenu={menuRow}
        onAuthor={authorRow}
        onTag={tagRow}
      />
      {item.replyCount > 0 ? (
        <Touchable onPress={() => expandRow(item)} feedback="dim" noAutoHitSlop style={styles.expander}>
          <View style={styles.expanderRule} />
          <Text variant="caption" weight="600" color={STAGE.fgMuted}>
            {expanded[item.id] ? 'Hide replies' : `View ${item.replyCount} ${item.replyCount === 1 ? 'reply' : 'replies'}`}
          </Text>
        </Touchable>
      ) : null}
      {expanded[item.id]
        ? (replies[item.id] ?? []).map(reply => (
          <View key={reply.id} style={styles.replyIndent}>
            <CommentRow
              comment={reply}
              parentId={item.id}
              mine={reply.author === myId}
              compact
              onLike={likeRow}
              onReply={replyToRow}
              onMenu={menuRow}
              onAuthor={authorRow}
              onTag={tagRow}
            />
          </View>
        ))
        : null}
    </View>
  ), [expanded, replies, myId, likeRow, replyToRow, menuRow, authorRow, tagRow, expandRow])

  const composerDisabled = sending || cooldown > 0 || !draft.trim()

  const body = () => {
    if (loading) {
      return (
        <View style={{ paddingTop: space.sm2 }}>
          {Array.from({ length: 5 }, (_, i) => (
            <View key={i} style={styles.row}>
              <Skeleton circle width={32} height={32} />
              <View style={{ flex: 1, gap: space.sm, paddingTop: space.xs }}>
                <Skeleton width="34%" height={11} />
                <Skeleton width="88%" height={12} />
                <Skeleton width="46%" height={12} />
              </View>
            </View>
          ))}
        </View>
      )
    }

    if (!rows.length && error) {
      return (
        <View style={styles.centre}>
          <Icon name={isNotFound(error) ? 'search' : 'error'} size={30} color={STAGE.fgFaint} />
          <Text variant="callout" color={STAGE.fgMuted} align="center" style={{ marginTop: space.sm2 }}>
            {errorText(error)}
          </Text>
          <Button label="Try again" onPress={() => { void loadFirst() }} variant="tinted" size="sm" style={{ marginTop: space.md2 }} />
        </View>
      )
    }

    if (!rows.length) {
      return (
        <View style={styles.centre}>
          <Icon name="comment" size={40} color={STAGE.fgFaint} />
          <Text variant="headline" color={STAGE.fg} align="center" style={{ marginTop: space.md }}>No comments yet</Text>
          <Text variant="callout" color={STAGE.fgMuted} align="center" style={{ marginTop: space.xs }}>Be the first to comment.</Text>
        </View>
      )
    }

    return (
      <FlashList
        data={rows}
        keyExtractor={keyExtractor}
        extraData={extraData}
        renderItem={renderItem}
        onEndReached={() => { void loadMore() }}
        onEndReachedThreshold={0.5}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space.lg }}
        ListFooterComponent={
          loadingMore
            ? <Text variant="caption" color={STAGE.fgFaint} align="center" style={{ paddingVertical: space.lg }}>Loading…</Text>
            : error
              ? <Touchable onPress={() => { void loadMore() }} feedback="dim" style={styles.footerRetry}>
                <Text variant="footnote" color={STAGE.danger} align="center">{errorText(error)} · Retry</Text>
              </Touchable>
              : <View style={{ height: 8 }} />
        }
      />
    )
  }

  return (
    <>
      <View style={styles.header}>
        <View style={styles.headerSpacer} />
        <Text variant="headline" color={STAGE.fg} align="center" style={{ flex: 1 }}>
          {count ? `${formatCount(count)} ${count === 1 ? 'comment' : 'comments'}` : 'Comments'}
        </Text>
        <Touchable onPress={onClose} feedback="scale" accessibilityLabel="Close comments" style={styles.headerSpacer}>
          <Icon name="close" size={20} color={STAGE.fgMuted} />
        </Touchable>
      </View>
      <View style={styles.sortRow} accessibilityRole="tablist">
        {(['top', 'newest'] as CommentSort[]).map(k => (
          <Touchable
            key={k}
            onPress={() => { if (sort !== k) setSort(k) }}
            feedback="dim"
            accessibilityRole="tab"
            accessibilityState={{ selected: sort === k }}
            style={[styles.sortChip, sort === k ? styles.sortChipOn : null]}
          >
            <Text variant="caption" weight="700" color={sort === k ? STAGE.fg : STAGE.fgMuted}>{k === 'top' ? 'Top' : 'Newest'}</Text>
          </Touchable>
        ))}
      </View>

      <View style={{ flex: 1 }}>{body()}</View>

      <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
        {blocked ? (
          <View style={styles.blockedStrip}>
            <Icon name="warning" size={14} color={STAGE.danger} />
            <Text variant="footnote" color={STAGE.danger} align="ui" style={{ flex: 1 }}>{blocked}</Text>
          </View>
        ) : null}
        {notices.node}
        {mod.node}

        {editing ? (
          <View style={styles.replyChip}>
            <Text variant="caption" color={STAGE.fgMuted}>Editing comment</Text>
            <Touchable
              onPress={() => { setEditing(null); setDraft('') }}
              feedback="dim"
              accessibilityLabel="Cancel edit"
            >
              <Icon name="close" size={13} color={STAGE.fgMuted} />
            </Touchable>
          </View>
        ) : replyTo ? (
          <View style={styles.replyChip}>
            <Text variant="caption" color={STAGE.fgMuted}>Replying to @{replyTo.handle}</Text>
            <Touchable onPress={cancelReply} feedback="dim" accessibilityLabel="Cancel reply">
              <Icon name="close" size={13} color={STAGE.fgMuted} />
            </Touchable>
          </View>
        ) : null}

        {commentsOff || serverOff ? (
          <View style={[styles.composer, styles.offStrip]}>
            <Icon name="lock" size={14} color={STAGE.fgMuted} />
            <Text variant="footnote" color={STAGE.fgMuted} align="ui" style={{ flex: 1 }}>Comments are turned off for this reel</Text>
          </View>
        ) : signedIn ? (
          <View style={styles.composer}>
            <Avatar uri={user?.profileImage} name={user?.displayName || user?.full} seed={user?.id} size={30} />
            <TextInput
              value={draft}
              onChangeText={v => { setDraft(v.slice(0, MAX_COMMENT)); if (blocked) setBlocked(null); if (notices.refusal || notices.held) notices.clear() }}
              maxLength={MAX_COMMENT}
              accessibilityHint={draft.length > MAX_COMMENT - 50 ? `${MAX_COMMENT - draft.length} characters left` : undefined}
              placeholder={editing ? 'Edit your comment…' : 'Add a comment…'}
              placeholderTextColor={STAGE.fgFaint}
              selectionColor={t.colors.cta}
              multiline
              style={[styles.input, { fontSize: t.type.callout.fontSize }]}
              editable={!sending && !mod.locked}
            />
            <Touchable
              onPress={() => { void mod.guard({ surface: replyTo && !editing ? 'reply' : 'comment', text: draft, parentId: replyTo && !editing ? String(replyTo.id) : undefined }, send) }}
              disabled={composerDisabled || mod.locked}
              feedback="scale"
              noAutoHitSlop
              accessibilityLabel={cooldown > 0 ? `Wait ${cooldown} seconds` : 'Send comment'}
              style={[
                styles.send,
                { backgroundColor: composerDisabled ? STAGE.fgGhost : t.colors.cta, width: cooldown > 0 ? 74 : 30 },
              ]}
            >
              {cooldown > 0
                ? <Text variant="caption" weight="700" color={composerDisabled ? STAGE.fg : t.colors.textOnCta}>Wait {cooldown}s</Text>
                : <Icon name="send" size={15} color={composerDisabled ? STAGE.fg : t.colors.textOnCta} />}
            </Touchable>
          </View>
        ) : (
          <View style={styles.composer}>
            <Button label="Sign in to comment" onPress={() => { requireAccount('comment', { kind: 'reel', id: String(postId) }) }} variant="onDark" block size="md" />
          </View>
        )}
        {/* The composer must clear the gesture-nav bar — Android is
            edge-to-edge, and a bar without this rides under the pill. */}
        <View style={{ height: insets.bottom }} />
      </KeyboardStickyView>

      {/* Same entries, same order, same words as the post surfaces. */}
      <ActionSheet
        visible={menu.visible && !confirmDelete.visible}
        onClose={menu.close}
        actions={[
          {
            label: 'Reply',
            icon: 'reply',
            hidden: !signedIn,
            onPress: () => {
              const target = menu.payload
              if (!target) return
              /* Depth is capped at 1 server-side: replying to a reply targets
                 the top-level ancestor, never a third level. */
              const ancestor = target.parentCommentId || target.id
              setEditing(null)
              beginReply(target, ancestor)
            },
          },
          {
            label: 'Copy text',
            icon: 'copy',
            onPress: async () => { if (menu.payload) { await Clipboard.setStringAsync(menu.payload.body); toast.ok('Copied') } },
          },
          {
            label: 'Edit comment',
            icon: 'edit',
            /* Past the server's 15-minute window the edit would only be refused after the user typed it. */
            hidden: !signedIn || menu.payload?.author !== user?.id || !canEditComment(menu.payload?.createdAt, serverNow()),
            onPress: () => {
              const target = menu.payload
              if (!target) return
              setReplyTo(null)
              setEditing(target)
              setDraft(target.body)
            },
          },
          {
            /* The canonical /report route, not a bare reason list: it collects
               the details field, carries the author for 'Block this account
               instead', and files one success sentence app-wide. */
            label: 'Report',
            icon: 'flag',
            destructive: true,
            hidden: !signedIn || menu.payload?.author === user?.id,
            onPress: () => {
              const target = menu.payload
              if (!target) return
              router.push(reportHref({
                targetType: 'COMMENT',
                targetId: target.id,
                authorId: target.author ? String(target.author) : undefined,
                name: target._author?.full || undefined,
                avatar: target._author?.profileImage || undefined,
                snippet: target.body || undefined,
              }))
            },
          },
          {
            label: menu.payload?.pinned ? S.unpinComment : S.pinComment,
            icon: menu.payload?.pinned ? 'unpin' : 'pin',
            /* Top-level comments only, and only where the reel endpoint exists. */
            hidden: !isCreator || apiMode !== 'reel' || !!menu.payload?.parentCommentId,
            onPress: () => { if (menu.payload) void togglePin(menu.payload) },
          },
          {
            label: 'Delete comment',
            icon: 'trash',
            destructive: true,
            hidden: !signedIn || (menu.payload?.author !== user?.id && !(isCreator && apiMode === 'reel')),
            onPress: () => { if (menu.payload) confirmDelete.open(menu.payload) },
          },
        ]}
      />

      {/* Word for word the post surfaces' copy — one wording per kind. */}
      <ConfirmSheet
        visible={confirmDelete.visible}
        onClose={() => { if (!deleting) confirmDelete.close() }}
        title="Delete this comment?"
        message="Its replies are deleted with it. This cannot be undone."
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onConfirm={() => { if (confirmDelete.payload) void removeComment(confirmDelete.payload) }}
      />
    </>
  )
}

/* ---------------------------------------------------------
   One comment.
   --------------------------------------------------------- */

/* `-` is NOT a handle character server-side, and a handle is 2–50 long —
   `@a` and `@some-name` both used to highlight here and neither pings. Kept as
   a split-and-keep pattern (the caption renderer below relies on the odd-index
   invariant) rather than importing mentionSpans, so the leading guard is
   written as a non-capturing lookahead-free bound: a `@` may not follow a word
   character or another `@`. */
const TOKEN = /(#[\p{L}\p{N}_]+|@[A-Za-z0-9._]{2,50})/u

const CommentRow = React.memo(function CommentRow({
  comment, mine, compact, parentId, onLike, onReply, onMenu, onAuthor, onTag,
}: {
  comment: ViewComment
  mine: boolean
  compact?: boolean
  /** The ancestor this row hangs under — set on replies, absent at top level.
   *  A scalar rather than a closure, so the handlers above stay shared. */
  parentId?: string
  onLike: (comment: ViewComment, parentId?: string) => void
  onReply: (comment: ViewComment, parentId?: string) => void
  onMenu: (comment: ViewComment) => void
  onAuthor: (comment: ViewComment) => void
  onTag: (tag: string) => void
}) {
  const t = useTheme()
  const labels = reelText(viewerLang(t.language))
  const like = React.useCallback(() => onLike(comment, parentId), [onLike, comment, parentId])
  const reply = React.useCallback(() => onReply(comment, parentId), [onReply, comment, parentId])
  const openMenu = React.useCallback(() => onMenu(comment), [onMenu, comment])
  const openAuthor = React.useCallback(() => onAuthor(comment), [onAuthor, comment])

  const runs = React.useMemo(() => {
    const parts = comment.body.split(TOKEN).filter(s => s !== '')
    return parts.map((part, i) => {
      if ((part.startsWith('#') || part.startsWith('@')) && part.length > 1) {
        return (
          <Text
            key={i}
            variant="callout"
            weight="600"
            color={STAGE.fg}
            onPress={part.startsWith('#') ? () => onTag(part.slice(1)) : undefined}
          >
            {part}
          </Text>
        )
      }
      return <Text key={i} variant="callout" color={STAGE.fgMuted}>{part}</Text>
    })
  }, [comment.body, onTag])

  return (
    <Touchable
      /* `haptic` rides onPress only, so the long-press buzzes for itself —
         the same `medium` the post comment row fires. */
      onLongPress={() => { fireHaptic('medium'); openMenu() }}
      feedback="none"
      noAutoHitSlop
      style={styles.row}
    >
      <Avatar
        uri={comment._author.profileImage}
        name={comment._author.full}
        seed={comment._author.id}
        size={compact ? 26 : 32}
        onPress={openAuthor}
      />
      <View style={{ flex: 1, gap: space.xs }}>
        {!compact && (comment.pinned || comment.featured) ? (
          <View style={styles.rowHead} accessibilityRole="text">
            <Icon name={comment.pinned ? 'pin' : 'star'} size={11} color={STAGE.fgFaint} />
            <Text variant="caption" weight="600" color={STAGE.fgFaint}>{comment.pinned ? labels.pinned : labels.topComment}</Text>
          </View>
        ) : null}
        <View style={styles.rowHead}>
          <Text variant="footnote" weight="600" color={STAGE.fgMuted} onPress={openAuthor}>
            @{comment._author.handle}
          </Text>
          <Text variant="caption" color={STAGE.fgFaint}>{comment.time}</Text>
          {comment.edited ? <Text variant="caption" color={STAGE.fgFaint}>· edited</Text> : null}
          {mine ? <Text variant="caption" color={STAGE.fgFaint}>· you</Text> : null}
        </View>
        <LimitedText limited={(comment as any).limited} mine={mine} note={(comment as any).limitedNote}>
          <Text variant="callout" color={STAGE.fgMuted} style={styles.body}>
            {/* A reply written with the "@username" flow already names the person; only an older one gets it here. */}
            {comment._replyToHandle && !opensWithMention(comment.body, comment._replyToHandle) ? (
              <Text variant="callout" weight="600" color={STAGE.fg}>@{comment._replyToHandle} </Text>
            ) : null}
            {runs}
          </Text>
        </LimitedText>
        <View style={styles.actionLine}>
          <Touchable onPress={reply} feedback="dim" noAutoHitSlop style={styles.replyBtn}>
            <Text variant="caption" weight="600" color={STAGE.fgFaint}>Reply</Text>
          </Touchable>
          {/* The affordance the menu never had: long-press stays as the
              accelerator, but a gesture nobody can see is not a control. */}
          <Touchable
            onPress={openMenu}
            feedback="dim"
            noAutoHitSlop
            accessibilityLabel="Comment actions"
            style={styles.replyBtn}
          >
            <Icon name="more" size={15} color={STAGE.fgFaint} />
          </Touchable>
        </View>
      </View>

      <Touchable
        onPress={like}
        feedback="scale"
        /* 30pt wide in a recycled row: keep the opt-out (no layout listener
           per comment) but pay the 44pt minimum explicitly — 7 is ⌈(44−30)/2⌉. */
        noAutoHitSlop
        hitSlop={7}
        accessibilityLabel={comment.liked ? 'Unlike comment' : 'Like comment'}
        style={styles.heart}
      >
        <Icon name="heart" size={17} filled={comment.liked} color={comment.liked ? STAGE.like : STAGE.fgFaint} />
        {comment.likes > 0 ? (
          <NumericText variant="caption" color={STAGE.fgFaint}>{formatCount(comment.likes)}</NumericText>
        ) : null}
      </Touchable>
    </Touchable>
  )
})

const styles = StyleSheet.create({
  header: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: STAGE.hairline,
  },
  headerSpacer: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  sortRow: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  sortChip: { minHeight: 30, paddingHorizontal: space.md, borderRadius: 15, justifyContent: 'center', borderWidth: 1, borderColor: STAGE.hairline },
  sortChipOn: { backgroundColor: STAGE.glassSoft, borderColor: 'rgba(255,255,255,0.4)' },
  offStrip: { gap: space.sm, alignItems: 'center' },
  centre: { paddingVertical: 60, alignItems: 'center', paddingHorizontal: space.xxxl },
  row: { flexDirection: 'row', gap: space.sm2, paddingHorizontal: space.lg, paddingVertical: space.sm2 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  body: { lineHeight: 19 },
  actionLine: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  replyBtn: { alignSelf: 'flex-start', paddingVertical: space.xs },
  heart: { alignItems: 'center', gap: space.xxs, paddingTop: space.xs, width: 30 },
  expander: { flexDirection: 'row', alignItems: 'center', gap: space.sm2, paddingStart: 60, paddingVertical: space.xs2 },
  expanderRule: { width: 22, height: StyleSheet.hairlineWidth, backgroundColor: STAGE.fgGhost },
  replyIndent: { paddingStart: 44 },
  footerRetry: { paddingVertical: space.md2 },
  blockedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm2,
    backgroundColor: 'rgba(194,72,61,0.14)',
  },
  replyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm2,
    paddingHorizontal: space.md2,
    paddingTop: space.sm2,
    paddingBottom: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: STAGE.hairline,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 96,
    paddingHorizontal: space.md2,
    paddingTop: space.sm,
    paddingBottom: space.sm,
    /* The ledger line's shape on a black stage: a field well is setback, never
       a capsule (DESIGN.md §6, §8.9). */
    ...setback(shape.field),
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.08)',
    color: STAGE.fg,
  },
  /* Widens to carry the cooldown label, so it is a button plate rather than an
     icon-only circle — setback, not a pill. */
  send: {
    height: 30,
    ...setback(shape.buttonSm),
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
