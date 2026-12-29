/* =========================================================
   The vertical pager, and everything a page needs to be live.

   Owns: the active index, the three-player pool, focus and
   AppState pausing, hydration of the active reel, its SSE
   subscription, the follow-status read, watch tracking, and
   every optimistic write. The two screens that use it (the tab
   and /reels/[id]) differ only in their top chrome and where
   their items come from, which is exactly what this split is
   for.

   Subscription discipline matters here: the per-user SSE cap
   is five emitters, so exactly ONE post channel is open at a
   time — the active reel's — and the comments route reuses
   that same channel rather than dialling its own.

   THE INDEX IS SETTLED, NEVER LIVE. Every page is exactly one
   viewport tall, so the settled page is `round(offsetY / h)`
   read at the end of a drag or a fling — no viewability pass,
   no per-frame work. It used to come from an 80%-visibility
   token, which flips at 20% of a DRAG: the source swaps, the
   hydration GET, the SSE resubscribe and the cell mount/unmount
   all fired mid-gesture, and a nudge that snapped back ran the
   whole cascade twice. Nothing derived from the index may move
   until the list has stopped.

   THE CELLS ARE RECYCLED. `getItemType` splits the two page
   kinds into two recycle pools, so the ReelCard that leaves the
   window at index n-2 is the same React subtree that arrives at
   index n+2 — the VideoView, the audio players and the gesture
   handlers are re-used with new props instead of being torn
   down and rebuilt inside every swipe. That is also why the
   card resets its own state on `post.id`.
   ========================================================= */
import { ReelShareV2 } from '@/features/reels/components/ReelShareV2'
import { shareV2Enabled } from '@/features/share/lib/shareBus'
import {
    api, applyPostDelta, errorText, isNotFound, isTransient,
} from '@/shared/api'
import { applySocialStatus, useSocialStatus } from '@/features/profiles/components/useSocialStatus'
import { wasRequested } from '@/features/profiles/components/followState'
import { useAuth } from '@/shared/session/AuthContext'
import { useUpdateSheetOpen } from '@/shared/update/sheetOpenPort'
import { requireAccount } from '@/shared/session/gatePort'
import { openGuestShare } from '@/features/guest/lib/shareBus'
import { useRealtime } from '@/shared/realtime/useRealtime'
import { mayAutoLoadPhotos } from '@/features/media/services/mediaPrefs'
import { SQUARE_STYLE, useSquareCorners, useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space, zIndex } from '@/shared/theme/tokens'
import { ActionSheet, ConfirmSheet, Icon, Sheet, Text, Touchable, fireHaptic, toast } from '@/shared/ui'
import * as Crypto from '@/shared/device/crypto'
import { MediaReviewNotice } from '@/features/media/components/MediaReviewNotice'
import { usePostEdits, usePostTombstones } from '@/features/feeds/components/postTombstones'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import * as Clipboard from '@/shared/device/clipboard'
import { Image } from 'expo-image'
import { useFocusEffect, useRouter } from 'expo-router'
import React from 'react'
import {
    AppState, RefreshControl, StyleSheet, View,
    type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native'
import { useHoldRecheck } from '@/features/reels/components/ModerationBadge'
import { armReelAudioSession, useReelsMute } from '@/features/reels/components/mute'
import { ReelCard, ReelStaticPage } from '@/features/reels/components/ReelCard'
import { ReelMoreSheet } from '@/features/reels/components/ReelMoreSheet'
import { copyReelLink } from '@/features/reels/components/reelActions'
import { useOverlayDoc, type OverlayDoc } from '@/features/reels/components/ReelOverlayLayer'
import { configureReelEvents, endReelSession, flushReelEvents, reelTelemetry } from '@/features/reels/components/reelEvents'
import { STAGE } from '@/features/reels/components/skin'
import { clipUrlOf, isStillReel, type ReelSourceKind, type ViewPost } from '@/features/reels/components/types'
import { useReelPlayerPool } from '@/features/reels/components/useReelPlayerPool'
import { useReelWatchTracker } from '@/features/reels/components/useReelWatchTracker'
import { useCommentsPanelOpen } from '@/features/reels/components/commentsPanel'
import {
  ReelDetailsSheet, ReelInsightsSheet, ReelQrSheet, ReelQualitySheet, ReelReportSheet, ReelShareSheet, ReelSpeedSheet,
} from '@/features/reels/components/ReelViewerSheets'
import { commentsOffOf, viewerOf } from '@/features/reels/components/viewerFields'
import { getReelPrefs, setReelPrefs, useReelPrefs } from '@/features/reels/services/reelPrefs'
import { fillText, reelErrorText, reelText } from '@/features/reels/lib/viewerStrings'
import { handleRun, viewerLang } from '@/features/reels/lib/viewerText'

import { FIRE_REACTION, isFired } from '@/features/posts/components/FireHeart'
import type { ReelWellbeing } from '@/features/reels/components/useReelFeed'

/** An older backend without the Reels-viewer endpoints answers 404 / 405 — fall back to the post API. */
const isOldServer = (e: any) => e?.status === 404 || e?.status === 405

/** Shallow-merge into the additive `_viewer` block (see viewerFields). */
function withViewer(p: ViewPost, patch: Record<string, any>): ViewPost {
  return { ...p, _viewer: { ...(p._viewer || {}), ...patch } } as ViewPost
}

export interface ReelPagerProps {
  items: ViewPost[]
  setItems: React.Dispatch<React.SetStateAction<ViewPost[]>>
  initialIndex?: number
  source: ReelSourceKind
  onIndexChange?: (index: number, item: ViewPost | undefined) => void
  onEndReached?: () => void
  refreshing?: boolean
  onRefresh?: () => void
  /** Absolute chrome drawn over the pager — segmented control, back chevron. */
  headerSlot?: React.ReactNode
  /** Where the top chrome ends; the mute chip is parked just under it. */
  chromeTop: number
  /** Tab bar + safe area. Everything bottom-anchored is offset by this. */
  bottomInset: number
  /** Continuation still loading — one page only, nothing more to prefetch. */
  locked?: boolean
  footer?: React.ReactNode
  /** For You: the engine has no more good reels — show a calm end page, never filler. */
  caughtUp?: boolean
  /** For You: the server's break / late-night guidance. */
  wellbeing?: ReelWellbeing | null
  /** A sheet is open over the pager (guest gate, nudge, settings): the reel pauses and resumes when it closes. */
  held?: boolean
}

/** Pages within this distance of the settled index render a full card (the one
 *  further out has no player and shows its poster — the pool window is still
 *  ±1, three decoders and no more).
 *
 *  Two matters more than it looks. With `drawDistance` set to one page,
 *  FlashList's engaged set is {index-1 … index+2} going forward and
 *  {index-2 … index+1} going back — so at ±2 every MOUNTED cell is a card and
 *  a page turn never changes a mounted cell's item type. That is what lets the
 *  recycler hand the whole subtree — VideoView, audio players, gesture
 *  handlers — from the page that left to the page that arrived, instead of
 *  destroying one and building the other inside the swipe. */
const LIVE = 2
/** Ask for the next batch this many pages before the end. */
const PREFETCH_PAGES = 3
/** Covers warmed this many pages ahead of the settled index. */
const PREFETCH_POSTERS = 3

export function ReelPager({
  items, setItems, initialIndex = 0, source, onIndexChange, onEndReached,
  refreshing, onRefresh, headerSlot, chromeTop, bottomInset, locked, footer, caughtUp, wellbeing, held,
}: ReelPagerProps) {
  const t = useTheme()
  const square = useSquareCorners()
  const router = useRouter()
  const { user } = useAuth()
  const listRef = React.useRef<FlashListRef<ViewPost>>(null)

  const [size, setSize] = React.useState({ w: 0, h: 0 })
  const [index, setIndex] = React.useState(() => Math.max(0, initialIndex))
  /* Under a running screen reader nothing may move without being asked
     (ThemeProvider's doctrine; the story viewer already honours it) — reels
     arrive PAUSED and the card's reader-only Play control starts them. */
  const suppressAutoplay = !!wellbeing?.suppressAutoplay
  const suppressRef = React.useRef(suppressAutoplay)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  suppressRef.current = suppressAutoplay
  const [userPaused, setUserPaused] = React.useState(() => t.a11y.screenReader || suppressAutoplay)
  const [breakDismissed, setBreakDismissed] = React.useState(false)
  const [appActive, setAppActive] = React.useState(true)
  const [focused, setFocused] = React.useState(true)
  const [muted, toggleMute] = useReelsMute()
  const [muteFlash, setMuteFlash] = React.useState(false)
  const [moreOpen, setMoreOpen] = React.useState(false)
  /* Reels Viewer sheets (§5–§8). Each holds the reel id it was opened for, so
     a swipe underneath never re-targets an open sheet. */
  const [shareFor, setShareFor] = React.useState<string | null>(null)
  const [reportFor, setReportFor] = React.useState<string | null>(null)
  const [insightsFor, setInsightsFor] = React.useState<string | null>(null)
  const [appealFor, setAppealFor] = React.useState<string | null>(null)
  const [quickFor, setQuickFor] = React.useState<string | null>(null)
  const [speedFor, setSpeedFor] = React.useState<string | null>(null)
  const [qualityFor, setQualityFor] = React.useState<string | null>(null)
  const [detailsFor, setDetailsFor] = React.useState<string | null>(null)
  /* Clear display (§5.1 P2): every card's chrome hidden until a tap. */
  const [clean, setClean] = React.useState(false)
  const prefs = useReelPrefs()
  const lang = viewerLang(t.language)
  const S = reelText(lang)

  const active: ViewPost | undefined = items[index]
  const activeId = active?.id ?? null
  const isMine = !!user?.id && active?.author === user.id
  const signedIn = !!user?.id

  /* Refs, not deps. Everything a card can call has to keep ONE identity for the
     life of the screen: FlashList memoises each cell on the identity of
     `renderItem`, so a callback rebuilt on every counter delta re-renders every
     mounted page — during the swipe, if the delta lands mid-flick. */
  const itemsRef = React.useRef(items)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  itemsRef.current = items
  const activeIdRef = React.useRef(activeId)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  activeIdRef.current = activeId
  const sizeRef = React.useRef(size)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  sizeRef.current = size
  const indexRef = React.useRef(index)
  const focusedRef = React.useRef(true)
  const appActiveRef = React.useRef(true)
  const unmountingRef = React.useRef(false)
  const endedId = React.useRef<string | null>(null)

  const postById = React.useCallback(
    (id: string | null | undefined) => (id ? itemsRef.current.find(p => p.id === id) : undefined),
    [],
  )

  /* ---- pausing ---------------------------------------------------------- */

  useFocusEffect(React.useCallback(() => {
    setFocused(true)
    /* Armed on every FOCUS, never once per mount: this pager lives on a tab
       that is mounted for the life of the process, and `setAudioModeAsync` is a
       full replace rather than a merge (mute.ts explains why). A call, a
       ringtone or a voice note taken since the last visit has already handed
       the session back to `mixWithOthers` — so a mount-only arm meant reels
       played under the user's music, and died on the silent switch, for the
       rest of the session. The call is cheap and idempotent. */
    armReelAudioSession()
    return () => setFocused(false)
  }, []))

  React.useEffect(() => {
    const sub = AppState.addEventListener('change', s => setAppActive(s === 'active'))
    return () => sub.remove()
  }, [])

  /* Reels Viewer §6: the comments and share sheets do NOT stop the video —
     "lower priority UI never stops the video unless the keyboard needs the
     space". The comments thread is a modal route, so the pager is blurred
     while it is up; the panel flag keeps it counted as visible. Leaving to
     a profile (a real navigation) still pauses, and coming back resumes the
     same reel at the same time (the pool keeps the player). */
  const commentsOpen = useCommentsPanelOpen()
  const visible = focused || commentsOpen
  /* An update sheet or the force screen is up (shared/update/sheetOpenPort): the video holds and resumes when it closes. */
  const updateOpen = useUpdateSheetOpen()
  const paused = userPaused || !!held || updateOpen || !visible || !appActive || !size.h

  const pool = useReelPlayerPool(items, index, { muted, paused, focused: visible, dataSaver: prefs.dataSaver })

  /* ---- events to the Reels engine ----------------------------------------
     Opened when a page settles while the pager is visible and the app is in
     the foreground; closed (with its exit reason) when any of those stops
     being true. `unmountingRef` is set by an effect declared BEFORE the
     tracker, so on unmount its cleanup runs first and the close reads 'back'. */
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  focusedRef.current = visible
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  appActiveRef.current = appActive
  React.useEffect(() => { configureReelEvents({ enabled: signedIn }) }, [signedIn])
  React.useEffect(() => () => { unmountingRef.current = true }, [])
  React.useEffect(() => {
    if (!activeId || !signedIn || !visible || !appActive) return
    const post = itemsRef.current.find(p => p.id === activeId)
    reelTelemetry.open(activeId, indexRef.current, post?.durationMs ?? null)
    return () => {
      const reason = unmountingRef.current ? 'back'
        : !appActiveRef.current ? 'app_background'
        : !focusedRef.current ? 'tab_switch'
        : endedId.current === activeId ? 'end'
        : 'swipe'
      reelTelemetry.close(reason)
      if (reason !== 'swipe' && reason !== 'end') void flushReelEvents()
    }
  }, [activeId, signedIn, visible, appActive])
  React.useEffect(() => () => { endReelSession() }, [])

  /* ---- hydration -------------------------------------------------------- */

  const hydrated = React.useRef(new Set<string>())
  const [overlayUrl, setOverlayUrl] = React.useState<string | null>(null)
  const overlayDoc: OverlayDoc | null = useOverlayDoc(overlayUrl)

  const merge = React.useCallback((full: ViewPost) => {
    setItems(prev => prev.map(p => (p.id === full.id
      /* The full read is authoritative for everything EXCEPT the ranking
         metadata, which only a feed row carries. */
      ? { ...p, ...full, media: full.media?.length ? full.media : p.media, source: p.source, rankScore: p.rankScore }
      : p)))
  }, [setItems])

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- empty input: aborts/clears the previous request's results in the same effect that starts new ones
    if (!activeId) { setOverlayUrl(null); return }
    /* A guest's rows are the public API's complete rows: the signed-in reads below would answer 401. */
    if (!signedIn) return
    if (hydrated.current.has(activeId)) {
      setOverlayUrl(items[index]?.overlayUrl ?? null)
      return
    }
    /* Clear FIRST. The read below is 150ms away and the state still holds the
       PREVIOUS page's document — without this, swiping onto an un-hydrated reel
       paints somebody else's text over it until its own read lands. */
    setOverlayUrl(null)
    let alive = true
    const timer = setTimeout(async () => {
      try {
        const row = itemsRef.current.find(p => p.id === activeId)
        /* Rows from the post-shaped lists (author, sound, following) carry no
           Reels-viewer fields; the reel item read fills them in. An older
           server 404s and the card falls back to the post fields. */
        const viewerRead = row?._viewer ? Promise.resolve(null) : api.reels.item(activeId).catch(() => null)
        const [full, item] = await Promise.all([api.posts.get(activeId), viewerRead])
        if (!alive) return
        hydrated.current.add(activeId)
        merge(item?._viewer ? { ...full, _viewer: item._viewer } as ViewPost : full)
        setOverlayUrl(full?.overlayUrl ?? null)
      } catch (e) {
        if (!alive) return
        /* A reel deleted between the feed read and the swipe: drop the page
           rather than leave a permanently blank one in the pager. */
        if (isNotFound(e)) setItems(prev => prev.filter(p => p.id !== activeId))
        else if (!isTransient(e)) toast.error(errorText(e))
      }
    }, 150)
    return () => { alive = false; clearTimeout(timer) }
  }, [activeId, signedIn])   // eslint-disable-line react-hooks/exhaustive-deps

  useHoldRecheck(active, isMine, merge)
  useReelWatchTracker({ postId: activeId, active: visible && appActive, signedIn })

  /* ---- follow state ------------------------------------------------------
     Never derived from `_author` or meFrom().isFollowing — neither is on the
     wire (USER_API §6.2). The social-status read is the only truth.

     It goes through the SHARED relationship cache rather than the private map
     this used to keep. That map was the third copy of the same idea in the
     app: it never cleared on sign-out (a second account inherited the first's
     edges), it coalesced nothing, and it re-asked for an author whose status a
     profile screen had read one swipe earlier — one request per swipe to a new
     author, paid twice. `null` still means "unknown", which is what keeps the
     pill hidden rather than wrong. */

  const authorId = active?.author ?? null
  /* Self and signed-out both resolve to "no relationship to read"; the hook
     declines the request for the second on its own. */
  const rel = useSocialStatus(authorId && authorId !== user?.id ? authorId : null)

  /* A guest sees the Follow pill (it opens the gate); a member's state is the relationship cache's, or unknown. */
  const isFollowing = !signedIn
    ? (authorId ? false : null)
    : !authorId || authorId === user?.id
      ? null
      : (rel.status?.isFollowing ?? null)

  /* ---- realtime ----------------------------------------------------------
     Counter events carry deltas, never values — all the arithmetic is local,
     and the actor's own action is filtered server-side, which is what makes
     the optimistic writes below safe. */

  const reconcile = React.useCallback(async () => {
    const id = activeIdRef.current
    if (!id) return
    try { merge(await api.posts.get(id)) } catch { /* the next event will do */ }
  }, [merge])

  useRealtime('posts', signedIn ? activeId : null, {
    onEvent: (evt: any) => {
      if (evt?.eventType === 'POST_DELETED') {
        setItems(prev => prev.filter(p => p.id !== activeIdRef.current))
        toast.info('This reel was deleted')
        return
      }
      if (evt?.eventType === 'POST_UPDATED') { void reconcile(); return }
      setItems(prev => prev.map(p => (p.id === activeIdRef.current ? applyPostDelta(p, evt) : p)))
    },
    /* Every (re)connect means "anything emitted while the socket was down is
       gone" — so it is a refetch, not just a log line. The FIRST connect is
       the exception: the hydration read above is already in flight for this
       exact id, and two GETs of one post per swipe is a swipe tax. */
    onConnected: () => {
      const id = activeIdRef.current
      if (id && hydrated.current.has(id)) void reconcile()
    },
  })

  /* ---- writes ------------------------------------------------------------
     Every one of these takes the id it acts on, so a card acts on ITSELF and
     the callback never has to close over the active row. The id is optional
     only because the more-sheet acts on whatever is on screen. */

  const patch = React.useCallback((id: string, fn: (p: ViewPost) => ViewPost) => {
    setItems(prev => prev.map(p => (p.id === id ? fn(p) : p)))
  }, [setItems])

  /* THE GATE (docs/guest): a guest never gets a sign-in redirect from here; the gate sheet opens and nothing is sent.
     Every write below asks first, naming the action and what it is done to. */
  const requireAuth = React.useCallback((action: string, kind: 'reel' | 'profile' | null = 'reel', id?: string | null) => {
    return requireAccount(action, kind && id ? { kind, id: String(id) } : null)
  }, [])

  /* Like / unlike (§5.3): the heart and count change at once (optimistic);
     rapid taps are DEBOUNCED so only the final state is sent; the write is a
     SET (PUT / DELETE /reels/{id}/like with an Idempotency-Key), so a retry or
     a doubled tap can never undo itself; a failure rolls back to the state
     before the first tap with a small non-blocking message; offline, the
     final state is retried a few times and reconciled with the server's
     answer. An older server falls back to the post like endpoints. */
  const likeTimers = React.useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; before: { liked: boolean; likes: number; myReaction: any } }>())
  /* The offline retry re-enters through a ref (a callback may not name itself). */
  const commitLikeRef = React.useRef<((postId: string, want: boolean, before: { liked: boolean; likes: number; myReaction: any }, attempt?: number) => Promise<void>) | null>(null)
  const commitLike = React.useCallback(async (
    postId: string, want: boolean, before: { liked: boolean; likes: number; myReaction: any }, attempt = 0,
  ): Promise<void> => {
    if (want === before.liked) return            // tapped back to where it started — nothing to send
    try {
      let liked: boolean
      let likes: number | null = null
      try {
        const r: any = await api.reels.setLike(postId, want, Crypto.randomUUID())
        liked = !!r?.liked
        likes = typeof r?.likes === 'number' ? r.likes : null
      } catch (e) {
        if (!isOldServer(e)) throw e
        const r: any = want ? await api.feed.like(postId) : await api.feed.unlike(postId)
        liked = !!r?.reacted
      }
      patch(postId, p => ({
        ...p, liked, myReaction: liked ? 'LIKE' : null,
        likes: likes != null && likes > 0 ? likes : (p.liked === liked ? p.likes : Math.max(0, p.likes + (liked ? 1 : -1))),
      } as ViewPost))
      if (liked && !before.liked) reelTelemetry.interaction(postId, 'like')
      else if (!liked && before.liked) reelTelemetry.ui(postId, 'unlike')
    } catch (e) {
      if (isTransient(e) && attempt < 3) {
        if (attempt === 0) toast.info(S.offlineQueued)
        setTimeout(() => { void commitLikeRef.current?.(postId, want, before, attempt + 1) }, 8000 * (attempt + 1))
        return
      }
      patch(postId, p => ({ ...p, ...before }))
      toast.error(S.actionFailed)
    }
  }, [patch, S])
  React.useEffect(() => { commitLikeRef.current = commitLike }, [commitLike])

  const like = React.useCallback((id?: string) => {
    const post = postById(id ?? activeIdRef.current)
    if (!post || !requireAuth('like', 'reel', post.id)) return
    const pending = likeTimers.current.get(post.id)
    const before = pending?.before ?? { liked: !!post.liked, likes: post.likes, myReaction: (post as any).myReaction ?? null }
    const want = !post.liked
    patch(post.id, p => ({ ...p, liked: want, myReaction: want ? 'LIKE' : null, likes: Math.max(0, p.likes + (want ? 1 : -1)) } as ViewPost))
    fireHaptic('light')
    if (pending) clearTimeout(pending.timer)
    const timer = setTimeout(() => {
      likeTimers.current.delete(post.id)
      void commitLike(post.id, want, before)
    }, 350)
    likeTimers.current.set(post.id, { timer, before })
  }, [patch, requireAuth, postById, commitLike])

  /* Hold the heart → the fired heart (FireHeart.tsx), stored as the LOVE reaction through the post react endpoint
     (reels are posts; the like and its counter exist once whatever the type). A pending debounced tap is folded in:
     its `before` is the true starting point for a rollback. Holding a heart already on fire changes nothing. */
  const fire = React.useCallback((id?: string) => {
    const post = postById(id ?? activeIdRef.current)
    if (!post || !requireAuth('like', 'reel', post.id)) return
    if (post.liked && isFired((post as any).myReaction)) return
    const pending = likeTimers.current.get(post.id)
    if (pending) { clearTimeout(pending.timer); likeTimers.current.delete(post.id) }
    const before = pending?.before ?? { liked: !!post.liked, likes: post.likes, myReaction: (post as any).myReaction ?? null }
    patch(post.id, p => ({ ...p, liked: true, myReaction: FIRE_REACTION, likes: before.liked ? before.likes : before.likes + 1 } as ViewPost))
    api.feed.react(post.id, FIRE_REACTION).then(
      () => { if (!before.liked) reelTelemetry.interaction(post.id, 'like') },
      () => { patch(post.id, p => ({ ...p, ...before } as ViewPost)); toast.error(S.actionFailed) },
    )
  }, [patch, requireAuth, postById, S])

  /* Save (§5.6): a SET as well — PUT / DELETE /reels/{id}/save. */
  const save = React.useCallback(async (id?: string) => {
    const post = postById(id ?? activeIdRef.current)
    if (!post || !requireAuth('save', 'reel', post.id)) return
    const before = { saved: post.saved, saves: post.saves }
    const want = !post.saved
    patch(post.id, p => ({ ...p, saved: want, saves: Math.max(0, p.saves + (want ? 1 : -1)) }))
    try {
      let saved: boolean
      let saves: number | null = null
      try {
        const r: any = await api.reels.setSave(post.id, want)
        saved = !!r?.saved
        saves = typeof r?.saves === 'number' ? r.saves : null
      } catch (e) {
        if (!isOldServer(e)) throw e
        const r: any = await api.posts.toggleSave(post.id)
        saved = !!r?.saved
      }
      patch(post.id, p => ({ ...p, saved, saves: saves ?? p.saves }))
      if (saved) reelTelemetry.interaction(post.id, 'save')
      else reelTelemetry.ui(post.id, 'unsave')
    } catch (e) {
      patch(post.id, p => ({ ...p, ...before }))
      toast.error(errorText(e))
    }
  }, [patch, requireAuth, postById])

  /* Repost (§5.1 P2): spreads the reel to the viewer's followers; the reel's
     own creator and publish date stay the original's. */
  const repost = React.useCallback(async (id: string, next: boolean) => {
    const post = postById(id)
    if (!post || !requireAuth('share_to_chat', 'reel', post.id)) return
    const v = viewerOf(post)
    const before = { viewer: v.viewer, reposts: v.reposts }
    patch(id, p => withViewer(p, { viewer: { ...(v.viewer || {}), reposted: next }, reposts: Math.max(0, (v.reposts ?? 0) + (next ? 1 : -1)) }))
    try {
      const r: any = await api.reels.setRepost(id, next)
      patch(id, p => withViewer(p, { viewer: { ...(viewerOf(p).viewer || {}), reposted: !!r?.reposted }, reposts: r?.reposts ?? viewerOf(p).reposts }))
      if (r?.reposted) toast.ok(S.reposted)
    } catch (e: any) {
      patch(id, p => withViewer(p, before))
      toast.error(isOldServer(e) && !e?.code ? 'Reposting is not available yet' : reelErrorText(e, lang, errorText(e)))
    }
  }, [patch, requireAuth, postById, S, lang])

  /* Share (§7.2) opens the share sheet: recent chats, story, repost, link,
     other apps. The sheet reports a completed share back for the counter. */
  const share = React.useCallback((id?: string) => {
    const target = id ?? activeIdRef.current
    if (!target) return
    /* A guest has no chats, so the chat share sheet (it reads the inbox) is not used: the guest sheet offers Copy link and the
       phone's share sheet with the PUBLIC link, and gates only "Send to a friend in Nibras". */
    if (!signedIn) { openGuestShare({ kind: 'reel', id: String(target) }); return }
    setShareFor(target)
  }, [signedIn])
  const onShared = React.useCallback((id: string, shares?: number) => {
    patch(id, p => ({ ...p, shares: typeof shares === 'number' && shares > 0 ? shares : p.shares + 1 }))
  }, [patch])

  /* Every reel of one author carries the same follow edge — keep their
     `followState` in step so a neighbour page never shows a stale pill. */
  const setAuthorFollowState = React.useCallback((authorId: string, following: boolean | 'requested') => {
    setItems(prev => prev.map(p => {
      if (p.author !== authorId) return p
      const was = String(viewerOf(p).followState || '').toUpperCase()
      const followsYou = was === 'FOLLOWS_YOU' || was === 'FOLLOWED_BY' || was === 'MUTUAL'
      /* A private account answers a follow with a REQUEST (PRIVATE_ACCOUNTS.md §4). */
      if (following === 'requested') return withViewer(p, { followState: 'REQUESTED' })
      return withViewer(p, { followState: following ? (followsYou ? 'MUTUAL' : 'FOLLOWING') : (followsYou ? 'FOLLOWS_YOU' : 'NONE') })
    }))
  }, [setItems])

  /* Optimistic into the shared cache, then the server's own `updatedStatus`
     over the top — which is what keeps the profile behind this reel agreeing
     without either of them refetching. */
  const follow = React.useCallback(async (id?: string) => {
    const target = id ?? postById(activeIdRef.current)?.author
    if (!target || !requireAuth('follow', 'profile', target)) return
    applySocialStatus(target, { isFollowing: true })
    setAuthorFollowState(target, true)
    try {
      const res: any = await api.users.follow(target)
      if (wasRequested(res)) {
        applySocialStatus(target, { isFollowing: false, isRequested: true, ...(res?.updatedStatus ?? {}) })
        setAuthorFollowState(target, 'requested')
        return
      }
      applySocialStatus(target, res?.updatedStatus ?? { isFollowing: true })
      const reelId = activeIdRef.current
      if (reelId) reelTelemetry.interaction(reelId, 'follow')
    } catch (e: any) {
      applySocialStatus(target, { isFollowing: false })
      setAuthorFollowState(target, false)
      toast.error(errorText(e))
    }
  }, [requireAuth, postById, setAuthorFollowState])

  const unfollow = React.useCallback(async (id?: string) => {
    const target = id ?? postById(activeIdRef.current)?.author
    if (!target) return
    applySocialStatus(target, { isFollowing: false })
    setAuthorFollowState(target, false)
    try {
      const res: any = await api.users.unfollow(target)
      applySocialStatus(target, res?.updatedStatus ?? { isFollowing: false })
      const gone = postById(activeIdRef.current)
      const who = handleRun(viewerOf(gone).handle || gone?._author?.handle || '')
      if (who) toast.ok(fillText(S.unfollowDone, { handle: who }))
    } catch (e) {
      applySocialStatus(target, { isFollowing: true })
      setAuthorFollowState(target, true)
      toast.error(errorText(e))
    }
  }, [postById, setAuthorFollowState, S])

  /* "Requested" tapped: withdraw the pending request, after a confirm (§5.4 — a
     relationship never changes on an accidental tap on the reel). */
  const [cancelFor, setCancelFor] = React.useState<string | null>(null)
  const cancelRequest = React.useCallback((authorId: string) => setCancelFor(authorId), [])
  const confirmCancelRequest = React.useCallback(async () => {
    const target = cancelFor
    setCancelFor(null)
    if (!target) return
    applySocialStatus(target, { isRequested: false, isFollowing: false })
    setAuthorFollowState(target, false)
    try {
      try { await api.users.cancelFollowRequest(target) } catch (e: any) {
        if (!(e?.status === 404 || e?.status === 405)) throw e
        await api.users.unfollow(target)
      }
    } catch (e) {
      applySocialStatus(target, { isRequested: true })
      setAuthorFollowState(target, 'requested')
      toast.error(errorText(e))
    }
  }, [cancelFor, setAuthorFollowState])

  const copySoundName = React.useCallback(async (id?: string) => {
    const name = postById(id ?? activeIdRef.current)?.soundName
    if (!name) return
    await Clipboard.setStringAsync(name)
    toast.ok('Sound name copied')
  }, [postById])

  /* A post read carries `audioTrackName` but no sound id, so there is nothing
     to build /sounds/{id} from. The library, pre-searched on the label, is the
     nearest honest destination. */
  const openSound = React.useCallback((id?: string) => {
    const post = postById(id ?? activeIdRef.current)
    const label = post?.soundName || viewerOf(post).sound?.title || ''
    if (post) reelTelemetry.ui(post.id, 'sound_open')
    router.push(label ? `/sounds?q=${encodeURIComponent(label)}` : '/sounds')
  }, [router, postById])

  const openAuthor = React.useCallback((id?: string) => {
    const author = id ?? postById(activeIdRef.current)?.author
    if (activeIdRef.current) reelTelemetry.ui(activeIdRef.current, 'profile_open')
    /* The public profile is addressed by username (a guest has no use for the account id). */
    const row = postById(activeIdRef.current)
    const handle = signedIn ? null : (row && row.author === author ? (row._author?.handle || viewerOf(row).handle) : null)
    if (author) router.push(`/u/${handle || author}`)
  }, [router, postById, signedIn])

  const openComments = React.useCallback((id?: string) => {
    const target = id ?? activeIdRef.current
    if (!target) return
    reelTelemetry.ui(target, 'comment_open')
    const off = commentsOffOf(postById(target))
    router.push(`/reels/comments/${target}${off ? '?off=1' : ''}`)
  }, [router, postById])

  const commentsOffNotice = React.useCallback(() => { toast.info(S.commentsOff) }, [S])

  /* The reels a delete took out, with the index each left from: Undo (or a failed delete request) puts the reel back in
     place instead of at the end of the feed. */
  const removedReels = React.useRef(new Map<string, { item: ViewPost; index: number }>())
  const onDeleted = React.useCallback((id: string) => {
    setItems(prev => {
      const at = prev.findIndex(p => String(p.id) === String(id))
      if (at >= 0) removedReels.current.set(String(id), { item: prev[at], index: at })
      return at >= 0 ? prev.filter(p => String(p.id) !== String(id)) : prev
    })
  }, [setItems])
  const onRestored = React.useCallback((id: string) => {
    const gone = removedReels.current.get(String(id))
    if (!gone) return
    removedReels.current.delete(String(id))
    setItems(prev => {
      if (prev.some(p => String(p.id) === String(id))) return prev
      const next = prev.slice()
      next.splice(Math.min(gone.index, next.length), 0, gone.item)
      return next
    })
  }, [setItems])

  /* Same drop, for a reel deleted somewhere else — its own detail screen, or
     the author's profile grid. A pager holding a deleted reel plays a video
     whose every engagement call 404s. */
  usePostTombstones(onDeleted, onRestored)
  /* Caption edits and comment counts from screens stacked over the pager (the comments route, the edit sheet). */
  const patchItem = React.useCallback((id: string, fn: (row: any) => any) => {
    setItems(prev => (prev.some(p => String(p.id) === id) ? prev.map(p => (String(p.id) === id ? fn(p) : p)) : prev))
  }, [setItems])
  usePostEdits(patchItem)

  /* "Not interested" / "Show fewer like this": the engine hears it at once, and
     the reel leaves the pager — the page under it simply becomes the next one. */
  const giveFeedback = React.useCallback((kind: 'not_interested' | 'show_fewer' | 'hide_creator', reelId?: string) => {
    const id = reelId ?? activeIdRef.current
    if (!id || !requireAuth('report', 'reel', id)) return
    const post = postById(id)
    reelTelemetry.feedback(id, kind === 'show_fewer' ? 'show_fewer' : 'not_interested')
    /* The engine's own endpoint when the server has it; the event above is
       the signal either way. */
    /* Optimistic: the reel is already gone from the pager. If the server refuses, say so (the engine
       still heard the event above) — never a silent success. */
    if (kind !== 'show_fewer') {
      api.reels.notInterested(id, kind === 'hide_creator' ? 'CREATOR' : 'REEL').catch((e: any) => {
        if (e?.status === 404 || e?.status === 405) return   // an older server: the event is the signal
        toast.error(reelErrorText(e, lang, errorText(e)))
      })
    }
    if (kind === 'hide_creator' && post) {
      setItems(prev => prev.filter(p => p.author !== post.author))
      toast.info(fillText(S.hideCreatorDone, { handle: handleRun(viewerOf(post).handle || post._author.handle) }))
      return
    }
    setItems(prev => prev.filter(p => p.id !== id))
    toast.info(kind === 'not_interested' ? S.notInterestedDone : "We'll show fewer reels like this")
  }, [requireAuth, setItems, postById, S, lang])

  const hideReel = React.useCallback((id: string) => { setItems(prev => prev.filter(p => p.id !== id)) }, [setItems])
  /* After a block / mute: every reel of that creator leaves the pager, quietly (the menu already toasted). */
  const removeAuthor = React.useCallback((authorId: string) => { setItems(prev => prev.filter(p => p.author !== authorId)) }, [setItems])

  /* Save long-press (§5.6, P2): choose a collection. A reel is a post, so the
     app's own save-to-collection screen serves it. */
  /* P3 extras: the QR sheet and the remix screen. */
  const [qrFor, setQrFor] = React.useState<string | null>(null)
  const openRemix = React.useCallback((id: string) => {
    if (!requireAuth('create', null)) return
    router.push(`/reels/remix/${id}`)
  }, [requireAuth, router])

  const saveToCollection = React.useCallback((id: string) => {
    if (!requireAuth('save', 'reel', id)) return
    router.push(`/post/${id}/save`)
  }, [requireAuth, router])

  const togglePlay = React.useCallback(() => {
    setUserPaused(p => {
      if (!p && activeIdRef.current) reelTelemetry.ui(activeIdRef.current, 'pause')
      return !p
    })
  }, [])
  const openMore = React.useCallback(() => setMoreOpen(true), [])
  const openQuick = React.useCallback((id: string) => setQuickFor(id), [])
  const openInsights = React.useCallback((id: string) => setInsightsFor(id), [])
  const openAppeal = React.useCallback((id: string) => setAppealFor(id), [])
  const exitClean = React.useCallback(() => setClean(false), [])
  const openTag = React.useCallback((tag: string) => {
    if (activeIdRef.current) reelTelemetry.ui(activeIdRef.current, 'tag_open')
    router.push(`/tags/${encodeURIComponent(tag)}`)
  }, [router])
  const openMention = React.useCallback((handle: string) => router.push(`/u/${encodeURIComponent(handle)}`), [router])

  /* ---- paging ------------------------------------------------------------
     One request per list, edge-triggered on the list actually growing.
     FlashList re-arms its own end-reached latch on every `data` identity —
     which here means every like, every save and every hydration merge — so the
     pixel threshold alone would re-ask on each of them. */

  const askedFor = React.useRef('')
  const requestMore = React.useCallback(() => {
    if (!onEndReached || locked) return
    const list = itemsRef.current
    /* Length AND tail id: a refresh can hand back a list of the same length
       made of different reels, and that one deserves its own request. */
    const stamp = `${list.length}:${list[list.length - 1]?.id ?? ''}`
    if (askedFor.current === stamp) return
    askedFor.current = stamp
    onEndReached()
  }, [onEndReached, locked])

  const settle = React.useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const h = sizeRef.current.h
    const count = itemsRef.current.length
    if (!h || !count) return
    const next = Math.max(0, Math.min(count - 1, Math.round(e.nativeEvent.contentOffset.y / h)))
    if (next === indexRef.current) return
    indexRef.current = next
    /* Plain event-handler calls, not a setState updater: an updater runs in the
       render phase, where a haptic fires two or three times and a nested
       dispatch is a "cannot update while rendering" warning at best. */
    fireHaptic('select')
    /* A server-side "no autoplay" (late night, minors) holds across swipes. */
    setUserPaused(suppressRef.current)
    setIndex(next)
    if (next >= count - PREFETCH_PAGES) requestMore()
  }, [requestMore])

  /* A finished clip turns its own page. Settled FIRST, scrolled second: the
     index moves the moment the clip ends (audio hands off, hydration and the
     SSE resubscribe start), while the page glides in behind it — the reel
     grammar, and the same order a fast flick produces anyway. The animated
     scroll's own momentum-end lands in `settle`, which sees an unchanged
     index and does nothing. No haptic: nothing the user did.

     The card already vetoes this during a scrub; here the pager declines it
     when the finishing page is no longer the one being watched (a swipe won
     the race), on the LAST page (the loop plays it again — there is nothing
     to advance to until the next batch lands), and under a screen reader,
     where nothing may move without being asked (ThemeProvider doctrine). */
  const goNext = React.useCallback((fromIndex: number) => {
    if (fromIndex !== indexRef.current) return
    const count = itemsRef.current.length
    const next = fromIndex + 1
    endedId.current = itemsRef.current[fromIndex]?.id ?? null
    if (next >= count) { requestMore(); return }
    indexRef.current = next
    setIndex(next)
    listRef.current?.scrollToIndex({ index: next, animated: true })
    if (next >= count - PREFETCH_PAGES) requestMore()
  }, [requestMore])

  /* A finished clip LOOPS by default (§6, owner decision 7: auto-scroll is an
     opt-in setting, default off). With auto-scroll on it turns the page —
     never under a screen reader, where nothing may move unasked. */
  const advanceFrom = React.useCallback((fromIndex: number) => {
    if (t.a11y.screenReader || !getReelPrefs().autoScroll) return
    goNext(fromIndex)
  }, [goNext, t.a11y.screenReader])

  /* Repeated playback failures move on regardless of auto-scroll (§11 #20). */
  const skipFrom = React.useCallback((fromIndex: number) => { goNext(fromIndex) }, [goNext])

  /* Screen-reader custom actions (§10): next / previous reel. */
  const goRelative = React.useCallback((delta: number) => {
    const count = itemsRef.current.length
    const next = Math.max(0, Math.min(count - 1, indexRef.current + delta))
    if (next === indexRef.current) return
    indexRef.current = next
    setIndex(next)
    listRef.current?.scrollToIndex({ index: next, animated: !t.prefs.reducedMotion })
    if (next >= count - PREFETCH_PAGES) requestMore()
  }, [requestMore, t.prefs.reducedMotion])
  const goNextA11y = React.useCallback(() => goRelative(1), [goRelative])
  const goPrevA11y = React.useCallback(() => goRelative(-1), [goRelative])

  /* The list can shrink under the index: a POST_DELETED over SSE, the
     more-sheet's delete, a 404 on hydrate, or a refresh that returns a shorter
     feed. Left alone, `items[index]` is undefined — the SSE channel and watch
     tracking go quiet while the pool keeps playing the deleted reel's audio
     over a page nobody can see. */
  React.useEffect(() => {
    if (!items.length) return
    const last = items.length - 1
    if (index <= last) return
    indexRef.current = last
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamps the pager index after the list shrank (external data change)
    setIndex(last)
    listRef.current?.scrollToIndex({ index: last, animated: false })
  }, [items.length, index])

  /* A refresh REPLACES the array — for-you re-ranks from scratch — so a tab
     re-tap at reel 12 would otherwise leave the pager parked at offset 12
     inside a list that no longer contains the reel it was showing: a different
     reel appears under the thumb with no transition. Both conditions matter.
     A deleted reel also vanishes from the list, but it takes the head with it
     only if it WAS the head, so this cannot fire on a delete mid-list. */
  const watchingId = React.useRef<string | null>(null)
  const headId = React.useRef<string | null>(null)
  React.useEffect(() => {
    const gone = !!watchingId.current && !items.some(p => p.id === watchingId.current)
    const reseeded = !!headId.current && !!items[0] && items[0].id !== headId.current
    if (gone && reseeded && indexRef.current !== 0) {
      indexRef.current = 0
      setIndex(0)
      listRef.current?.scrollToOffset({ offset: 0, animated: false })
    }
    headId.current = items[0]?.id ?? null
    watchingId.current = items[indexRef.current]?.id ?? null
  }, [items])

  React.useEffect(() => { onIndexChange?.(index, items[index]) }, [index])   // eslint-disable-line react-hooks/exhaustive-deps

  /* The pool pre-attaches the ±1 clips; the COVERS are what every page past
     that shows the instant it scrolls in, and only a warm expo-image cache
     paints on the first frame of a fast flick. Length, not identity, in the
     deps — a like must not walk the window again, and the seen-set makes the
     re-runs that do happen a few Set lookups. Urls only: a reel whose cover
     IS its video file has nothing an image cache can hold. */
  const posterWarm = React.useRef(new Set<string>())
  React.useEffect(() => {
    /* Warming posters is exactly the "download before you asked" the
       auto-download preference governs. Never, or wi-fi-only on mobile data,
       means the poster loads when the page arrives instead. */
    if (!mayAutoLoadPhotos()) return
    const list = itemsRef.current
    for (let i = index + 1; i <= index + PREFETCH_POSTERS && i < list.length; i++) {
      const post = list[i]
      const m = post?.media?.[0]
      const uri = isStillReel(post) ? m?.url : m?.poster
      if (!uri || uri === clipUrlOf(post) || posterWarm.current.has(uri)) continue
      posterWarm.current.add(uri)
      void Image.prefetch(uri, 'memory-disk').catch(() => {})
    }
  }, [index, items.length])

  /* The chip is 34px of glass over moving video — too easy to miss. A 1.2s
     confirmation is what tells the user their tap landed. */
  const firstMuteRender = React.useRef(true)
  React.useEffect(() => {
    if (firstMuteRender.current) { firstMuteRender.current = false; return }
    if (activeIdRef.current) reelTelemetry.interaction(activeIdRef.current, muted ? 'sound_off' : 'sound_on')
    setMuteFlash(true)
    const id = setTimeout(() => setMuteFlash(false), 1200)
    return () => clearTimeout(id)
  }, [muted])

  /* Two recycle pools, keyed on the same boundary renderItem uses. A cell that
     leaves the window releases its key to the pool of its own type, so the
     page arriving on the other side reuses that subtree. Beyond LIVE nothing
     is ever engaged (see the constant), so the plate is what a programmatic
     jump lands on, not something a swipe passes through. */
  const getItemType = React.useCallback(
    (_item: ViewPost, i: number) => (Math.abs(i - index) <= LIVE ? 'reel' : 'plate'),
    [index],
  )

  const keyOf = React.useCallback((item: ViewPost) => item.id, [])

  const renderItem = React.useCallback(({ item, index: i }: { item: ViewPost; index: number }) => {
    if (!size.h) return <View style={{ width: size.w, height: size.h }} />
    if (Math.abs(i - index) > LIVE) {
      return <ReelStaticPage post={item} width={size.w} height={size.h} bottomInset={bottomInset} />
    }
    const isActive = i === index
    return (
      <ReelCard
        post={item}
        pageIndex={i}
        active={isActive}
        width={size.w}
        height={size.h}
        player={pool.getPlayer(i)}
        clipStatus={pool.statusOf(i)}
        onRetryClip={pool.retry}
        overlayDoc={isActive ? overlayDoc : null}
        muted={muted}
        paused={!isActive || paused}
        isFollowing={isActive ? isFollowing : null}
        followState={viewerOf(item).followState}
        cleanDisplay={clean}
        onExitClean={exitClean}
        onQuickMenu={openQuick}
        onInsights={openInsights}
        onAppeal={openAppeal}
        onCommentsOff={commentsOffNotice}
        onSkip={skipFrom}
        onNext={goNextA11y}
        onPrevious={goPrevA11y}
        speed={prefs.speed}
        captions={prefs.captions}
        autoPip={prefs.autoPip}
        isMine={!!user?.id && item.author === user.id}
        signedIn={signedIn}
        bottomInset={bottomInset}
        onEnded={advanceFrom}
        onTogglePlay={togglePlay}
        onLike={like}
        onFire={fire}
        onSave={save}
        onSaveLongPress={saveToCollection}
        onShare={share}
        onComments={openComments}
        onMore={openMore}
        onFollow={follow}
        onCancelRequest={cancelRequest}
        onAuthor={openAuthor}
        onTag={openTag}
        onMention={openMention}
        onSound={openSound}
        onCopySound={copySoundName}
      />
    )
  }, [
    size, index, pool, overlayDoc, muted, paused, isFollowing, user, signedIn, bottomInset,
    like, fire, save, saveToCollection, share, openComments, follow, cancelRequest, openAuthor, openSound, copySoundName,
    togglePlay, openMore, openTag, openMention, advanceFrom,
    clean, exitClean, openQuick, openInsights, openAppeal, commentsOffNotice, skipFrom, goNextA11y, goPrevA11y, prefs.speed, prefs.captions, prefs.autoPip,
  ])

  /* Mount-time only. A later append must never re-scroll the list. */
  const firstScroll = React.useMemo(
    () => Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)) || undefined,
    [],   // eslint-disable-line react-hooks/exhaustive-deps
  )

  /* Render-time lookups read `items` (state), never the ref. */
  const itemOf = (id: string | null) => (id ? items.find(p => p.id === id) : undefined)

  return (
    <View
      style={styles.root}
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout
        setSize(s => (s.w === width && s.h === height ? s : { w: width, h: height }))
      }}
    >
      {size.h > 0 ? (
        <FlashList
          ref={listRef}
          data={items}
          extraData={`${index}|${muted}|${paused}|${isFollowing}|${clean}|${prefs.speed}|${prefs.captions}|${prefs.autoPip}`}
          renderItem={renderItem}
          keyExtractor={keyOf}
          getItemType={getItemType}
          /* One page of lookahead: the engaged set stays a stable ±1 window
             instead of the default 250px, which lets the previous page leave
             and re-enter it two or three times per swipe. */
          drawDistance={size.h}
          /* pagingEnabled ALONE. `snapToInterval` silently turns native paging
             off on iOS (ScrollView.js forces pagingEnabled false whenever it is
             set) and hands the snap to the interval path, which — with
             disableIntervalMomentum pinning the origin to the release point —
             floors a short upward flick back onto the page you started on. */
          pagingEnabled
          /* Every row is exactly one viewport tall, so there is nothing for
             anchor correction to correct; left on, it applies a native
             contentOffset nudge on every setItems and lands one mid-fling. */
          maintainVisibleContentPosition={{ disabled: true }}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          onMomentumScrollEnd={settle}
          /* A drag released with no velocity never produces a momentum event. */
          onScrollEndDrag={settle}
          onEndReached={requestMore}
          onEndReachedThreshold={1}
          initialScrollIndex={firstScroll}
          ListFooterComponent={(caughtUp && !locked ? (
            <CaughtUpPage width={size.w} height={size.h} bottomInset={bottomInset} onRefresh={onRefresh} />
          ) : footer) as any}
          /* Paging is what makes this safe to keep: a flick moves exactly one
             page, so the only place the scroller can overscroll into the
             refresh control is the first one. Mid-list it can neither fire nor
             shift the page geometry with its ~60pt of transient inset. */
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                tintColor={STAGE.fgMuted}
                colors={[t.colors.cta]}
                progressBackgroundColor={STAGE.plate}
              />
            ) : undefined
          }
        />
      ) : null}

      {headerSlot}

      <Touchable
        onPress={() => { fireHaptic('light'); toggleMute() }}
        feedback="scale"
        noAutoHitSlop
        accessibilityLabel={muted ? 'Unmute reels' : 'Mute reels'}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        style={[styles.muteChip, square ? SQUARE_STYLE : null, { top: chromeTop }]}
      >
        <Icon name={muted ? 'mute' : 'volume'} size={16} color={STAGE.fg} />
      </Touchable>

      {muteFlash ? (
        <View style={styles.muteToast} pointerEvents="none">
          <Icon name={muted ? 'mute' : 'volume'} size={13} color={STAGE.fg} />
          <Text variant="caption" weight="600" color={STAGE.fg}>{muted ? 'Sound off' : 'Sound on'}</Text>
        </View>
      ) : null}

      {wellbeing?.takeBreak && !breakDismissed ? (
        <BreakCard
          top={chromeTop + 44}
          minutes={wellbeing.breakAfterMinutes}
          lateNight={wellbeing.lateNight}
          onDismiss={() => setBreakDismissed(true)}
          onPause={() => { setUserPaused(true); setBreakDismissed(true) }}
        />
      ) : null}

      <ReelMoreSheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        post={active ?? null}
        isMine={isMine}
        isFollowing={isFollowing}
        onDeleted={onDeleted}
        onEdited={merge}
        onShare={share}
        onUnfollow={unfollow}
        onFeedback={signedIn ? giveFeedback : undefined}
        signedIn={signedIn}
        onSaveToCollection={() => { if (activeId) saveToCollection(activeId) }}
        onRemoveAuthor={removeAuthor}
        onDetails={() => { if (activeId) setDetailsFor(activeId) }}
        onSpeed={() => { if (activeId) setSpeedFor(activeId) }}
        onQuality={() => { if (activeId) setQualityFor(activeId) }}
        onInsights={isMine && activeId ? () => setInsightsFor(activeId) : undefined}
        onReport={() => { if (activeId && requireAuth('report', 'reel', activeId)) setReportFor(activeId) }}
        onQr={() => { if (activeId) setQrFor(activeId) }}
        onRemix={() => { if (activeId) openRemix(activeId) }}
      />

      <ReelShareEntry
        visible={!!shareFor}
        onClose={() => setShareFor(null)}
        post={itemOf(shareFor) ?? null}
        signedIn={signedIn}
        isMine={!!user?.id && itemOf(shareFor)?.author === user.id}
        reposted={!!viewerOf(itemOf(shareFor)).viewer?.reposted}
        onShared={onShared}
        onRepost={(id, next) => { void repost(id, next) }}
        onNotInterested={() => { if (shareFor) giveFeedback('not_interested', shareFor) }}
        onReport={() => { if (shareFor && requireAuth('report', 'reel', shareFor)) setReportFor(shareFor) }}
        onQr={() => { if (shareFor) setQrFor(shareFor) }}
        onRemix={() => { if (shareFor) openRemix(shareFor) }}
      />
      <ReelQrSheet visible={!!qrFor} onClose={() => setQrFor(null)} post={itemOf(qrFor) ?? null} />
      <ConfirmSheet
        visible={!!cancelFor}
        onClose={() => setCancelFor(null)}
        title="Cancel follow request?"
        message="They won't be told. You can ask to follow them again later."
        confirmLabel="Cancel request"
        icon="personRemove"
        onConfirm={() => { void confirmCancelRequest() }}
      />
      <ReelReportSheet
        visible={!!reportFor}
        onClose={() => setReportFor(null)}
        post={itemOf(reportFor) ?? null}
        onReported={hideReel}
      />
      <ReelInsightsSheet visible={!!insightsFor} onClose={() => setInsightsFor(null)} post={itemOf(insightsFor) ?? null} />
      <ReelSpeedSheet visible={!!speedFor} onClose={() => setSpeedFor(null)} postId={speedFor} />
      <ReelQualitySheet visible={!!qualityFor} onClose={() => setQualityFor(null)} postId={qualityFor} post={itemOf(qualityFor) ?? null} />
      <ReelDetailsSheet visible={!!detailsFor} onClose={() => setDetailsFor(null)} post={itemOf(detailsFor) ?? null} />
      <Sheet visible={!!appealFor} onClose={() => setAppealFor(null)} title={S.appeal} maxHeightRatio={0.6}>
        <View style={{ paddingHorizontal: space.xl, paddingBottom: space.lg }}>
          {appealFor && viewerOf(itemOf(appealFor)).ownerStatus?.appealMediaId ? (
            <MediaReviewNotice assetId={String(viewerOf(itemOf(appealFor)).ownerStatus?.appealMediaId)} />
          ) : (
            <Text variant="callout" tone="secondary" align="ui">{S.unavailable}</Text>
          )}
        </View>
      </Sheet>
      <ActionSheet
        visible={!!quickFor}
        onClose={() => setQuickFor(null)}
        actions={[
          signedIn && quickFor && itemOf(quickFor)?.author !== user?.id
            ? { label: S.notInterested, icon: 'close', onPress: () => { if (quickFor) giveFeedback('not_interested', quickFor) } }
            : null,
          quickFor ? { label: itemOf(quickFor)?.saved ? S.unsave : S.save, icon: 'bookmark', onPress: () => { void save(quickFor) } } : null,
          quickFor && signedIn ? { label: S.saveToCollection, icon: 'gallery', onPress: () => { const id = quickFor; setQuickFor(null); setTimeout(() => saveToCollection(id), 90) } } : null,
          quickFor && signedIn ? { label: S.copyLink, icon: 'link', onPress: () => { void copyReelLink(quickFor, S) } } : null,
          { label: S.speed, icon: 'clock', onPress: () => setSpeedFor(quickFor) },
          { label: S.clearDisplay, icon: 'eyeOff', onPress: () => setClean(true) },
          { label: prefs.autoScroll ? S.autoScrollOff : S.autoScrollOn, icon: 'down', onPress: () => setReelPrefs({ autoScroll: !prefs.autoScroll }) },
        ]}
      />
    </View>
  )
}

/* The end of the engine's good reels. A whole calm page rather than filler or an
   error: the point of the feed is satisfaction, not time spent. */
function CaughtUpPage({ width, height, bottomInset, onRefresh }: {
  width: number; height: number; bottomInset: number; onRefresh?: () => void
}) {
  return (
    <View style={[styles.endPage, { width, height, paddingBottom: bottomInset }]}>
      <Icon name="check" size={30} color={STAGE.fg} />
      <Text variant="title3" weight="700" color={STAGE.fg} align="center">You&rsquo;re all caught up</Text>
      <Text variant="callout" color={STAGE.fgMuted} align="center">
        That&rsquo;s everything good for now. Come back later — or look in on your friends.
      </Text>
      {onRefresh ? (
        <Touchable onPress={onRefresh} feedback="scale" haptic="light" noAutoHitSlop accessibilityLabel="Check for new reels" style={styles.endBtn}>
          <Text variant="subhead" weight="700" color={STAGE.fg}>Check again</Text>
        </Touchable>
      ) : null}
    </View>
  )
}

/* The break nudge (§14.10): a quiet card, never a wall. Dismissing it is always one tap. */
function BreakCard({ top, minutes, lateNight, onDismiss, onPause }: {
  top: number; minutes: number; lateNight: boolean; onDismiss: () => void; onPause: () => void
}) {
  return (
    <View style={[styles.breakCard, { top }]} accessibilityRole="alert">
      <Text variant="subhead" weight="700" color={STAGE.fg}>Take a break?</Text>
      <Text variant="footnote" color={STAGE.fgMuted}>
        {lateNight
          ? "It's late. Your reels will be here in the morning."
          : `You've been watching for about ${minutes} minutes.`}
      </Text>
      <View style={styles.breakRow}>
        <Touchable onPress={onPause} feedback="scale" haptic="light" noAutoHitSlop accessibilityLabel="Pause reels" style={styles.breakBtn}>
          <Text variant="caption" weight="700" color={STAGE.fg}>Pause</Text>
        </Touchable>
        <Touchable onPress={onDismiss} feedback="dim" noAutoHitSlop accessibilityLabel="Keep watching" style={styles.breakBtn}>
          <Text variant="caption" weight="600" color={STAGE.fgMuted}>Keep watching</Text>
        </Touchable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: STAGE.black },
  endPage: { alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xl, backgroundColor: STAGE.black },
  endBtn: {
    height: 38, paddingHorizontal: space.lg, marginTop: space.sm, alignItems: 'center', justifyContent: 'center',
    ...setback(shape.chip), borderCurve: 'continuous', borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)', backgroundColor: STAGE.glass,
  },
  breakCard: {
    position: 'absolute', alignSelf: 'center', start: 24, end: 24, gap: space.xs2, padding: space.md,
    ...setback(shape.chip), borderCurve: 'continuous', backgroundColor: STAGE.glassStrong, zIndex: zIndex.reelOverlay,
  },
  breakRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs2 },
  breakBtn: { height: 32, paddingHorizontal: space.sm2, alignItems: 'center', justifyContent: 'center' },
  muteChip: {
    position: 'absolute',
    end: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: STAGE.glassStrong,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: zIndex.reelChrome,
  },
  muteToast: {
    position: 'absolute',
    alignSelf: 'center',
    top: '44%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs2,
    paddingHorizontal: space.md,
    height: 32,
    /* A chip, not a pill — see DESIGN.md §8.9. The mute BUTTON above stays a
       circle: icon-only round buttons are sanctioned. */
    ...setback(shape.chip),
    borderCurve: 'continuous',
    backgroundColor: STAGE.glassStrong,
    zIndex: zIndex.reelChrome,
  },
})

/** The reel share sheet: the unified sheet while EXPO_PUBLIC_SHARE_V2 ≠ "off", else the previous one. */
const ReelShareEntry = (props: React.ComponentProps<typeof ReelShareSheet>) => (shareV2Enabled() ? <ReelShareV2 {...props} /> : <ReelShareSheet {...props} />)
