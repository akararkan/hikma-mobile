/* =========================================================
   Home — the ranked feed.

   One request paints the whole screen (`GET /feed/home`:
   items + an authoritative nextCursor), and three
   rules from FEED_API shape everything below:

   THE PERSONALISED FEED (feed v2). The page comes from
   `GET /feed/for-you` (or `/feed/following` for the Following tab): followed posts,
   what the people you follow reacted to or discussed, interests,
   discovery and a Reels carousel, composed by the server. Each card
   carries WHY it is here (`_story`): the "Sara and 2 others you follow
   liked this" line, a friend's comment under the post, and the controls
   that act on it (hide, not interested, show fewer, mute friend
   activity, why am I seeing this). Qualified impressions go back to the
   server so the feed learns from what was actually seen.

   1. Render `items` IN THE ORDER RECEIVED. `rankScore` is
      telemetry; re-sorting on it fights the diversity re-ranker
      and breaks the cursor.
   2. `nextCursor` is authoritative and `null` means the end.
      Ranked order is not chronological, so it can never be
      derived from the last row.
   3. Explore injections are FIRST-PAGE ONLY. A cursor
      page with none of them is normal, not a degraded read.

   The FEED_NEW_POST hint can only ever produce the pill: a
   ranked feed cannot blind-prepend, because where a post
   belongs is a server decision.

   TWO TABS, mirroring the web's FeedPage (there is no per-account-type tab — everyone publishes everything):

     For you    the ranked pipeline (reactions, comments, watching and sharing; GET /feed/for-you);
     Following  the newest posts of the people you follow (GET /feed/following, chronological).
     There used to be a "Latest" tab; it is Following now (owner, 2026-12-30).

   The web's right-hand rail (research desk, open questions,
   trending tags) has no column to live in on a phone, so those
   surfaces ride IN the timeline as discovery bands — which also
   means an account with a quiet follow graph still meets
   research and Q&A content on day one.
   ========================================================= */
import { api, errorText, isTransient } from '@/shared/api'
import {
    FeedFolio, QnaBand, ResearchRail, TrendingBand,
    type OpenQuestionItem, type ResearchRailItem, type TrendTagItem,
} from '@/features/feeds/components/DiscoveryBands'
import { ComposerRow } from '@/features/feeds/components/ComposerRow'
import { isReelPost, openReelIn } from '@/features/reels/components/openReel'
import { FeedCard, type FeedCardProps } from '@/features/feeds/components/FeedCard'
import { feedPlate, plateColors } from '@/features/feeds/components/plate'
import { ReelsUnit } from '@/features/feeds/components/ReelsUnit'
import { WhySeeingThisSheet } from '@/features/feeds/components/WhySeeingThisSheet'
import { setImpressionContext } from '@/features/feeds/components/feedImpressions'
import {
  DEFAULT_HOME_TAB, EMPTY_COPY, HOME_TAB_OPTIONS, drawableRows, emptyKindOf, shouldReadAnotherPage, surfaceOf, type HomeTab,
} from '@/features/feeds/lib/homeTabs'
import { FIRE_REACTION, isFired } from '@/features/posts/components/FireHeart'
import { takeCreatedPost } from '@/features/feeds/components/feedInbox'
import { notePostDeleted, usePostEdits, usePostTombstones } from '@/features/feeds/components/postTombstones'
import { canEditContent } from '@/shared/lib/roles'
import { qna } from '@/features/qna/components/api'
import { emitQna } from '@/features/qna/components/events'
import { FeedSkeleton } from '@/features/feeds/components/FeedSkeleton'
import { NewPostsPill } from '@/features/feeds/components/NewPostsPill'
import { warmTray } from '@/features/stories/components/trayStore'
import { takeWarmHomePage } from '@/features/feeds/components/feedWarm'
import { STRIP_CARDS, SuggestionStrip, useSuggestionActions, useSuggestionList, type SuggestedAccount } from '@/features/suggestions'
import type { FeedItem, FeedRow, PostView } from '@/features/feeds/components/types'
import { useFeedTracking, useIsActiveVideo } from '@/features/feeds/components/useFeedTracking'
import { ComposeFab } from '@/shared/navigation/ComposeFab'
import { useTabRetap } from '@/shared/navigation/tabEvents'
import { PostMenuSheet, type FeedMenuActions, type PostMenuTarget } from '@/features/posts/components/PostMenuSheet'
import { useEngagement } from '@/features/posts/components/useEngagement'
import { StoryRail } from '@/features/stories/components/StoryRail'
import { ContinueDraftCard, UploadTracker } from '@/features/create'
import { useAuth, useAuthGate } from '@/shared/session/AuthContext'
import { useNotificationEvents, useNotificationUnread, useReconcile } from '@/shared/realtime/RealtimeContext'
import { useAfterInteractions } from '@/shared/hooks/useAfterInteractions'
import { mark } from '@/shared/perf/marks'
import { useEvent } from '@/shared/hooks/useAsync'
import { usePaged } from '@/shared/hooks/usePaged'
import { useTabBarClearance } from '@/shared/hooks/useTabBarClearance'
import { markPymkShown, pymkDue } from '@/features/profiles/services/pymkTimer'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
    ActionSheet, ConfirmSheet, EmptyState, ErrorState, Header, ListFooter, Screen, SegmentedControl, Wordmark, fireHaptic, toast,
} from '@/shared/ui'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { useFocusEffect, useRouter } from 'expo-router'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, {
    useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring, type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { followUiOf, setFollow } from '@/features/profiles/components/followActions'
import type { SocialStatus } from '@/features/profiles/components/useSocialStatus'
import { guestBranch } from '@/shared/session/guestBranch'
import { GuestHomeRoute } from '@/features/guest/views/routes'

const PAGE_SIZE = 20
/* One delayed retry for a 503, and one only: the datastore-unavailable family
   is transient by contract, and a loop turns one outage into two. */
const TRANSIENT_RETRY_MS = 2500
/* The segmented row the header carries under the wordmark:
   2 top + 40 control (34 cell + 2×3 track padding) + 10 bottom. */
const SEG_ROW_H = 52
/* What a degraded, empty first page asks the retry state to say (the server answered, but with nothing to show). */
const DEGRADED_ERROR = { status: 503, code: 'FEED_DEGRADED' }


/* Where the discovery bands sit (0-based item index each lands AFTER).
   Research leads — it is the app's identity — then people, questions,
   trending. A short page appends whatever never reached its slot, so a
   quiet follow graph still gets the full tour. */
const RESEARCH_SLOT = 1
const QNA_SLOT = 6
const TREND_SLOT = 9
/** A further "Suggested for you" strip every this many posts after the first (BRIEF §4.1: "then not again for 20 posts"). */
const PYMK_EVERY = 21

/* FlashList's imperative handle exposes getScrollableNode(), which is how
   reanimated finds the real scroll view and attaches the worklet handler
   natively — FlashList's own (JS) virtualization handler keeps working
   untouched beside it. The cast is only there because createAnimatedComponent
   cannot carry the generic through. */
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList as React.ComponentType<any>) as unknown as typeof FlashList

/* Kind-qualified: feed rows mix entity families (posts, research, questions) whose ids are allowed to collide
   across types. */
/* Perf marks (docs/perf): module scope keeps the identity stable, and `mark`
   only records the FIRST hit, so a re-mounted feed cannot move the numbers. */
const onFeedListLoad = () => { mark('feed_first_item_visible'); mark('first_interaction_ready') }
const keyExtractor = (item: FeedRow) => `${item.kind ?? 'POST'}:${item.id}`
const getItemType = (item: FeedRow) => item.kind ?? 'POST'

/* The list header, module-scope for a stable identity: a fresh component per
   render would be a new ViewHolder identity and re-render the whole story
   tray (avatars, seal rings) on every unrelated screen render.

   The order is the argument: the dateline says what day it is, the composer
   says what YOU can do, the tray says who has posted in the last day — and
   only then does somebody else's post begin. A timeline that opens on a
   stranger's photograph reads as a magazine; this reads as a place you are
   a member of. */
function FeedListHeader() {
  const t = useTheme()
  const c = t.colors
  return (
    <>
      <FeedFolio />
      {/* Uploads in flight (needs-attention first, max 3) and the "continue your draft" offer — spec §5.5 / §3.4. */}
      <UploadTracker />
      <ContinueDraftCard />
      <ComposerRow />
      {/* The tray takes the plate too — a bare rail on the clay ground under
          a column of plates reads as a rail that failed to load its card. */}
      <View style={[feedPlate, styles.tray, plateColors(c)]}>
        <StoryRail />
      </View>
    </>
  )
}

function HomeScreen() {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const gate = useAuthGate()
  const { user } = useAuth()
  const { t: tr } = useTranslation()
  /* The narrow badges context: this screen needs one counter, and the shell
     surface would re-render the whole feed on every presence/typing frame. */
  /* The notification counter ALONE — the shared unread object used to drag
     this whole screen through every counted chat message. */
  const notificationUnread = useNotificationUnread()

  const listRef = React.useRef<FlashListRef<FeedRow>>(null)
  const [tab, setTab] = React.useState<HomeTab>(DEFAULT_HOME_TAB)
  const [followed, setFollowed] = React.useState<Set<string>>(() => new Set())
  /* Pending requests to private accounts: these read "Requested", never "Following". */
  const [requested, setRequested] = React.useState<Set<string>>(() => new Set())
  const [newPosts, setNewPosts] = React.useState(0)
  const [muted, setMuted] = React.useState(true)
  /* State, not a ref: the target is READ in JSX (PostMenuSheet's `post`), and
     a render-time ref read bailed the compiler out of the whole screen. The
     target survives close so the sheet has content through its exit slide. */
  const [menu, setMenu] = React.useState<{ open: boolean; target: PostMenuTarget | null }>({ open: false, target: null })
  /* The reaction picker, the "Why am I seeing this?" sheet and the
     "Not interested" follow-up each remember their target. */
  const [why, setWhy] = React.useState<{ open: boolean; postId: string | null; contentType?: 'POST' | 'RESEARCH' | 'QUESTION' }>({ open: false, postId: null })
  /* The research / question card menu (feed controls only). */
  const [itemMenu, setItemMenu] = React.useState<{ id: string; contentType: 'RESEARCH' | 'QUESTION'; author?: string; _author?: any } | null>(null)
  /* Your own paper or question: Edit and Delete instead of "not interested in yourself". */
  const [deleteItem, setDeleteItem] = React.useState<{ id: string; contentType: 'RESEARCH' | 'QUESTION' } | null>(null)
  const [deletingItem, setDeletingItem] = React.useState(false)
  const [notInterested, setNotInterested] = React.useState<PostMenuTarget | null>(null)

  /* The discovery surfaces — the web rail's data, banded into the list. */
  const [openQuestions, setOpenQuestions] = React.useState<OpenQuestionItem[]>([])
  const [researchShelf, setResearchShelf] = React.useState<ResearchRailItem[]>([])
  const [trends, setTrends] = React.useState<TrendTagItem[]>([])

  /* Scroll state lives entirely on the UI thread — nothing here may setState,
     because a re-render mid-gesture is when a dropped frame shows most.
     `atTop` is only READ from JS handlers (tab retap, feed-new-post), and a
     shared-value read is synchronous, so no state mirror is needed. */
  const scrollY = useSharedValue(0)
  const lastY = useSharedValue(0)
  const fabShown = useSharedValue(1)
  const fabTarget = useSharedValue(1)
  const atTop = () => scrollY.value < 8

  /* pymkDue() is read ONCE and frozen — a lazy useState initializer does
     exactly that, and unlike a render-time ref read it doesn't bail the
     compiler out of this whole screen. Re-evaluating per render would let the
     strip vanish under the reader's thumb as the cooldown ticked past. */
  const [pymkAllowed] = React.useState(pymkDue)

  const enabled = gate === 'allow'

  /* The transition gate. The TIMELINE is never behind it — `feed` fires on
     mount as it always did, because a home feed that is a skeleton for an
     extra quarter second is not smoother, it is slower. What waits are the
     four SECOND-TIER reads that used to land in the middle of the slide:
     the three discovery-band leaderboards and PYMK.
     Under reduced motion there is no slide and this is `true` on frame one. */
  const ready = useAfterInteractions()

  /* The story tray, in PARALLEL with feed page 1: the rail is FlashList
     header content, so its own mount (and the refresh the hook fires there)
     otherwise waits for the feed's first page — the rings popped in a full
     round-trip late and shoved the first post down. */
  React.useEffect(() => { warmTray(user?.id) }, [user?.id])

  /* The ranked pipeline is stateless and deterministic (feed/algorithm.md):
     the same content window scores the same way on every read, so a
     pull-to-refresh with nothing new returns the identical page — which reads
     as "refresh does nothing". Owner's call: when a FIRST page comes back as
     exactly the set already on screen, rotate it so the reader meets it in a
     new order. Cursor pages are never touched (nextCursor stays authoritative)
     and a page with any new content renders in server order, so the ranked
     contract only bends on a provably-stale repeat. */
  /* The feed session the SERVER gave this scroll. Passed back on every later
     page so "one story per post" and the friend-activity budget hold across
     pages; a first page (open, pull-to-refresh, tab switch) starts a new one. */
  const sessionRef = React.useRef<string | null>(null)

  const feed = usePaged<FeedItem>(
    ({ cursor, pageSize, signal }) => {
      if (!cursor) sessionRef.current = null
      const args = { cursor: cursor ?? undefined, limit: pageSize, sessionId: sessionRef.current ?? undefined, signal } as any
      /* usePaged aborts this on refresh/unmount — dropping `signal` made the
         abort a no-op on the wire and pinned skeletons behind a stalled
         request. */
      const wire = (at?: string | null) => {
        const a = { ...args, cursor: at ?? args.cursor }
        return (tab === 'following' ? api.feed.following(a) : api.feed.forYou(a)) as Promise<any>
      }
      /* The splash may already have this exact page in flight (feedWarm,
         kicked during the brand hold). For you FIRST pages only — Following
         and every later page always go to the wire, and the cache is spent
         on the one consult. */
      const read: Promise<any> = !cursor && tab === 'for-you'
        ? takeWarmHomePage().then(warm => warm ?? wire())
        : wire()
      return read.then(async (first: any) => {
        /* Server order, untouched. The only rows dropped are the ones that cannot be drawn (an unreadable story, a
           Reels carousel with no reels). A page that holds nothing else but still has a cursor is read past, a few
           times at most, so a window of hidden or deleted candidates never reads as an empty feed. */
        let res = first
        let rows = drawableRows(res.items as FeedItem[])
        for (let tries = 1; shouldReadAnotherPage({ drawable: rows.length, nextCursor: res.nextCursor, tries }); tries++) {
          res = await wire(res.nextCursor)
          rows = drawableRows(res.items as FeedItem[])
        }
        sessionRef.current = res.sessionId ?? first.sessionId ?? sessionRef.current
        setImpressionContext(surfaceOf(tab), sessionRef.current)
        return {
          items: rows,
          nextCursor: res.nextCursor,
          extra: { degraded: !!(first.degraded || res.degraded), allCaughtUp: !!res.allCaughtUp },
        }
      })
    },
    { mode: 'cursor', pageSize: PAGE_SIZE, enabled, deps: [tab, enabled] },
  )

  const { items, loading, refreshing, loadingMore, done, error } = feed
  const { reload: reloadFeed, refresh: refreshFeed } = feed
  const emptyKind = emptyKindOf({ tab, count: items.length, loading, degraded: !!feed.extra?.degraded })

  /* ---------- discovery surfaces ---------- */

  /* Every surface fail-opens to []: a band is a garnish, and a broken
     leaderboard must never take the feed with it. Research and questions are
     SAMPLED from a wider read so each pull-to-refresh deals a different hand
     — the bands are discovery, and discovery that never changes stops being
     looked at. Trending stays in rank order (it IS an ordering). */
  const pullDiscovery = React.useCallback(() => {
    const deal = <T,>(rows: T[], n: number): T[] => {
      const pool = [...rows]
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[pool[i], pool[j]] = [pool[j], pool[i]]
      }
      return pool.slice(0, n)
    }
    api.qna.feed({ limit: 20 })
      .then((r: any) => {
        const open = (r?.items || []).filter((q: any) => q.status === 'OPEN')
        setOpenQuestions(deal(open, 3))
      })
      .catch(() => {})
    api.research.feed({ size: 16 })
      .then((rows: any) => setResearchShelf(deal(rows || [], 8)))
      .catch(() => {})
    api.tags.trending({ scope: 'ALL', limit: 10 })
      .then((rows: any) => {
        /* Dedupe by tag: the endpoint can return the same tag twice (seen on
           live data), and the chip key needs one row per tag. */
        const seen = new Set<string>()
        setTrends((rows || []).filter((x: any) => x.tag && !seen.has(x.tag) && seen.add(x.tag)).slice(0, 8))
      })
      .catch(() => {})
  }, [])

  /* Three leaderboard reads for three garnishes that sit at item slots 1, 6
     and 9 — none of them is the feed, and none of them can even be BANDED into
     the list until the first page lands. Firing them during the slide bought
     nothing and cost three parses on the JS thread mid-transition.
     Pull-to-refresh calls pullDiscovery directly and is untouched. */
  React.useEffect(() => {
    if (enabled && ready) pullDiscovery()
  }, [enabled, ready, pullDiscovery])

  /* The list is emptied with the switch: the other tab's posts must never sit under this tab's label while its first
     page is on the way (usePaged keeps the old rows until the new ones land). */
  const { setItems: setFeedItems } = feed
  const pickTab = React.useCallback((k: HomeTab) => {
    if (k === tab) return
    setFeedItems([])
    setNewPosts(0)
    setTab(k)
  }, [tab, setFeedItems])

  /* ---------- people you may know ---------- */

  /* "Suggested for you" (docs/suggestions/BRIEF.md §4.1): one list for every strip in the timeline (after
     the 5th post, then every 21 posts), read once the slide has settled. The server ranks; this screen only
     shows. Skeleton cards hold the slot while it loads; a failed or empty read draws no strip at all. */
  const sugg = useSuggestionList('people', { limit: STRIP_CARDS * 3, enabled: enabled && pymkAllowed && ready })
  const suggActions = useSuggestionActions(sugg)
  const [pymkClosed, setPymkClosed] = React.useState(false)
  const pymkLoading = sugg.status === 'idle' || sugg.status === 'loading'
  /* Three accounts earn the slot; once it is on screen it stays while any card is left, so following a few
     never makes the strip vanish under the reader's thumb. */
  const suggItems = sugg.items
  /* Latched during render (React's "adjust state while rendering" pattern), not in an effect. */
  const [pymkLatched, setPymkLatched] = React.useState(false)
  if (!pymkLatched && pymkAllowed && suggItems.length >= 3) setPymkLatched(true)
  const pymkShown = suggItems.length >= 3 || (pymkLatched && suggItems.length > 0)
  const showPymk = pymkAllowed && !pymkClosed && sugg.status !== 'error' && (pymkLoading || pymkShown)

  React.useEffect(() => {
    /* The clock only starts when cards ACTUALLY render — burning the
       window on a load that returned nobody would cost the user hours. */
    if (pymkLatched) markPymkShown()
  }, [pymkLatched])

  /* ---------- realtime ---------- */

  useNotificationEvents(e => {
    if (e.type !== 'feed-new-post') return
    /* The composer already inserted our own post; a hint about it would show a
       pill that refreshes to exactly what is already on screen. */
    if (user?.id && String((e as any).authorId) === String(user.id)) return
    if (atTop()) { void feed.refresh(); return }
    setNewPosts(n => n + 1)
  }, enabled)

  /* Every (re)connect means "you may have missed hints" — reconcile via REST. */
  useReconcile(() => { void feed.refresh() }, enabled)

  /* Keyed on `feed.reload` (stable), not `feed`: under realtime churn a
     fresh feed identity per render would clear and re-arm this timeout
     forever, pushing the retry back indefinitely. */
  React.useEffect(() => {
    if (!error || items.length || !isTransient(error)) return
    const id = setTimeout(() => { void feed.reload() }, TRANSIENT_RETRY_MS)
    return () => clearTimeout(id)
  }, [error, items.length, feed.reload])

  useFocusEffect(React.useCallback(() => {
    const fresh = takeCreatedPost()
    if (fresh) {
      feed.prepend({ ...fresh, kind: 'POST' } as FeedItem)
      listRef.current?.scrollToOffset({ offset: 0, animated: false })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []))

  /* The feed's own PostMenuSheet drops the row through `onDeleted`. This is
     the other direction: a post deleted on the DETAIL screen this feed pushed
     to — or in the reel pager, or from a profile grid — used to stay in the
     feed until the next refresh, because the 204 reached only the screen that
     fired it. */
  /* A deleted reel can also sit INSIDE a reels row, whose own id is the row's, not the reel's. */
  const unitIdsRef = React.useRef<string[]>([])
  React.useEffect(() => {
    unitIdsRef.current = (items as any[]).filter(r => r?.kind === 'REELS_UNIT').map(r => String(r.id))
  }, [items])
  const { remove: removeRow, patch: patchRow } = feed
  const dropDeleted = React.useCallback((id: string) => {
    removeRow(id)
    for (const unitId of unitIdsRef.current) {
      patchRow(unitId, (u: any) => (u?.reels?.some((r: any) => String(r.id) === id)
        ? { ...u, reels: u.reels.filter((r: any) => String(r.id) !== id) }
        : u))
    }
  }, [removeRow, patchRow])
  /* Undo (and a failed delete request) puts the row back where it was: usePaged remembers the index it left from. */
  usePostTombstones(dropDeleted, feed.restore)
  /* The paper and question shelves keep their own copies: a paper or question deleted anywhere leaves them too. */
  const dropFromShelves = React.useCallback((id: string) => {
    setResearchShelf(list => (list.some(r => String(r.id) === id) ? list.filter(r => String(r.id) !== id) : list))
    setOpenQuestions(list => (list.some(q => String(q.id) === id) ? list.filter(q => String(q.id) !== id) : list))
  }, [])
  usePostTombstones(dropFromShelves)
  /* Edits made anywhere (the edit screen, a reel caption) patch this feed's copy too. */
  usePostEdits(feed.patch)

  /* ---------- interactions ---------- */

  const patch = React.useCallback((id: string, fn: (p: any) => any) => {
    feed.patch(id, prev => fn(prev) as FeedItem)
  }, [feed.patch])

  const { toggleLike, react, toggleSave } = useEngagement<any>(patch)
  const { viewabilityConfig, onViewableItemsChanged } = useFeedTracking({ impressions: true })

  /* The masthead is a control, not a label: tapping the wordmark does what
     re-tapping the tab does — top of the feed, and a refresh if you are
     already there. One behaviour, two ways in. */
  const backToTop = React.useCallback(() => {
    if (atTop()) { void feed.refresh(); return }
    listRef.current?.scrollToOffset({ offset: 0, animated: true })
  }, [atTop, feed])

  useTabRetap('index', backToTop)

  const showNew = () => {
    setNewPosts(0)
    listRef.current?.scrollToOffset({ offset: 0, animated: true })
    void feed.refresh()
  }

  /* Through the shared follow write (profiles/components/followActions): a private
     account answers with a REQUEST, and the button says so from the server's state. */
  const follow = React.useCallback(async (authorId: string) => {
    const id = String(authorId)
    const wasFollowing = followed.has(id)
    const wasRequested = requested.has(id)
    const show = (s: SocialStatus) => {
      const ui = followUiOf(s)
      setFollowed(prev => withMember(prev, id, ui === 'following'))
      setRequested(prev => withMember(prev, id, ui === 'requested'))
    }
    try {
      show(await setFollow(id, !(wasFollowing || wasRequested), { wasFollowing, onOptimistic: show }))
    } catch (e) {
      setFollowed(prev => withMember(prev, id, wasFollowing))
      setRequested(prev => withMember(prev, id, wasRequested))
      /* The button springs back — say why, like every other follow path. */
      toast.error(errorText(e))
    }
  }, [followed, requested])

  const openItem = React.useCallback((item: FeedItem) => {
    switch (item.kind) {
      case 'RESEARCH': router.push(`/research/${item.id}`); break
      case 'QUESTION': router.push(`/qna/${item.id}`); break
      default:
        /* Reels share the generic POST row shape in the home feed, but their
           immersive player, continuation feed and three-player pool live at
           /reels/[id] rather than the ordinary post detail route. */
        if (isReelPost(item)) openReelIn(router, [item], item, { src: 'for-you' })
        else router.push(`/post/${item.id}`)
    }
  }, [router])

  /* ---------- rows ---------- */

  /* How many strips the list can fill: the first always (it shows the skeleton), the rest need three accounts. */
  const pymkStrips = Math.max(1, Math.floor((suggItems.length - 3) / STRIP_CARDS) + 1)

  const rows = React.useMemo<FeedRow[]>(() => {
    const out: FeedRow[] = []

    /* Server order untouched, discovery banded between rows.
       Bands whose slot the page never reaches are appended — a two-post feed
       still shows the research desk and the open questions. */
    const bands: FeedRow[] = []
    if (researchShelf.length) bands.push({ kind: 'RESEARCH_RAIL', id: '__research' })
    if (openQuestions.length) bands.push({ kind: 'QNA_BAND', id: '__qna' })
    if (trends.length) bands.push({ kind: 'TRENDING', id: '__trending' })
    const slotOf = (row: FeedRow) =>
      row.kind === 'RESEARCH_RAIL' ? RESEARCH_SLOT
        : row.kind === 'QNA_BAND' ? QNA_SLOT
        : TREND_SLOT
    /* The shift-on-slot walk below needs ascending slots. */
    bands.sort((a, b) => slotOf(a) - slotOf(b))

    if (!items.length) {
      /* Never a blank list: a quiet For you, an empty Following, or a degraded first page each say what to do. */
      out.push({ kind: 'EMPTY_NOTE', id: '__empty' }, ...bands)
      return out
    }

    /* After the 5th post, then every 21 posts while the list has three more accounts for the next strip. */
    const pymkAt = Math.min(4, items.length - 1)
    items.forEach((item, i) => {
      out.push(item)
      if (showPymk && i >= pymkAt && (i - pymkAt) % PYMK_EVERY === 0) {
        const strip = (i - pymkAt) / PYMK_EVERY
        if (strip === 0 || pymkStrips > strip) out.push({ kind: 'PYMK', id: `__pymk:${strip}`, strip })
      }
      while (bands.length && slotOf(bands[0]) === i) out.push(bands.shift() as FeedRow)
    })
    out.push(...bands)
    return out
  }, [items, showPymk, pymkStrips, researchShelf.length, openQuestions.length, trends.length])

  const headerH = insets.top + t.layout.headerHeight + SEG_ROW_H
  /* Memoized: a fresh style object per render makes FlashList re-measure its
     content container on renders that moved nothing.

     The bottom was `insets.bottom + 60`, which is not the tab bar. TabBar
     renders at `tabBarHeight + max(insets.bottom, 8)` — 98pt with a home
     indicator, 72pt without — so the last card sat 4pt under the bar on an
     iPhone 15 and 12pt under it on a phone with no indicator. Derived now
     (hooks/useTabBarClearance), from the same two tokens the bar uses. */
  const bottomPad = useTabBarClearance()
  const listPad = React.useMemo(
    () => ({ paddingTop: headerH, paddingBottom: bottomPad }),
    [headerH, bottomPad],
  )
  const hairline = useAnimatedStyle(() => ({ opacity: Math.min(1, scrollY.value / 24) }))

  const reducedMotion = t.prefs.reducedMotion
  const spring = t.motion.spring
  const onScroll = useAnimatedScrollHandler({
    onScroll: e => {
      const y = e.contentOffset.y
      /* Tuck the create button away while the reader is moving DOWN the feed,
         and bring it back the moment they reverse or stop near the top. The
         threshold keeps a jittery finger from flickering it. The whole thing
         runs as a worklet: visibility is a shared value the FAB consumes
         directly, so a scroll frame never schedules React work. */
      const dy = y - lastY.value
      if (Math.abs(dy) > 6) {
        const next = dy < 0 || y < 40 ? 1 : 0
        if (fabTarget.value !== next) {
          fabTarget.value = next
          fabShown.value = reducedMotion ? next : withSpring(next, spring)
        }
        lastY.value = y
      }
      scrollY.value = y
    },
  }, [reducedMotion, spring])

  /* ---------- row plumbing ----------
     Every handler handed to a row is identity-stable (useEvent), and every
     per-row prop is a scalar — that is what lets FeedCard's React.memo skip
     the rows a render did not touch. */

  const onFollow = useEvent((authorId: string) => { void follow(authorId) })
  const onLike = useEvent((p: PostView) => { void toggleLike(p) })
  const onSave = useEvent((p: PostView) => { void toggleSave(p) })
  const onSaveLongPress = useEvent((p: PostView) => router.push(`/post/${p.id}/save`))
  const onShare = useEvent((p: PostView) => router.push(`/post/${p.id}/share`))
  const onComment = useEvent((p: PostView) => router.push({ pathname: '/post/[id]', params: { id: p.id, focus: 'comment' } }))
  const onMenu = useEvent((p: PostView) => {
    /* Papers and questions get the feed's own controls (no post actions) — FEED_V2.md lets the same feedback model
       teach the feed about them. */
    const kind = (p as any).kind
    if (kind === 'RESEARCH' || kind === 'QUESTION') {
      setItemMenu({ id: String(p.id), contentType: kind, author: (p as any).author, _author: (p as any)._author })
      return
    }
    /* The first friend named on the "…you follow liked this" line is the one
       "Mute friend activity" offers to mute. */
    const a = p._story?.social?.actors?.[0]
    setMenu({
      open: true,
      target: {
        id: p.id, author: p.author, saved: p.saved, _author: p._author, targetType: 'POST',
        type: p.type, canEdit: p.canEdit, status: p.status,
        friend: a ? { id: a.id, name: a.name } : null,
      },
    })
  })
  const ownItem = !!itemMenu && canEditContent(user, { author: itemMenu.author ?? itemMenu._author?.id })
  const deleteOwnItem = useEvent(async () => {
    if (!deleteItem || deletingItem) return
    const { id, contentType } = deleteItem
    setDeletingItem(true)
    try {
      try {
        if (contentType === 'RESEARCH') await api.research.remove(id)
        else await qna.remove(id)
      } catch (e: any) {
        if (e?.status !== 404) throw e        // already gone is what the user asked for
      }
      /* Every list holding it (this feed, the profile tabs, saved, the Q&A tabs) drops it. */
      notePostDeleted(id)
      if (contentType === 'QUESTION') emitQna('question:deleted', { id })
      setDeleteItem(null)
      toast.ok(tr(contentType === 'RESEARCH' ? 'feedCard.paperDeleted' : 'feedCard.questionDeleted'))
    } catch (e: any) {
      toast.error(errorText(e))
    } finally {
      setDeletingItem(false)
    }
  })
  /* Holding the heart gives the fired heart (FireHeart.tsx); a heart already on fire stays as it is. */
  const onLikeLongPress = useEvent((p: PostView) => { if (!(p.liked && isFired(p.myReaction))) void react(p as any, FIRE_REACTION) })
  const onPressSocial = useEvent((p: PostView) => router.push(`/post/${p.id}/reactors`))
  const closeMenu = useEvent(() => setMenu(m => ({ ...m, open: false })))
  /* ---------- the feed's own controls ---------- */

  /* One path for every "tell the feed" action. The row leaves at once for
     Hide / Not interested (the server also excludes it from every surface),
     and every action carries an Undo that reverses what it taught. */
  const sendFeedback = useEvent(async (
    target: PostMenuTarget, kind: string, scope: string, reason: string | undefined, done: string, drop: boolean,
  ) => {
    const id = String(target.id)
    try {
      const res: any = await api.feed.feedback({ postId: id, kind, scope, reason, contentType: (target as any).contentType })
      if (drop) feed.remove(id)
      toast.info(done, {
        label: 'Undo',
        onPress: async () => {
          try { await api.feed.undoFeedback(res.feedbackId); if (drop) void feed.refresh() }
          catch (e) { toast.error(errorText(e)) }
        },
      })
    } catch (e) {
      toast.error(errorText(e))
    }
  })

  const feedMenu = React.useMemo<FeedMenuActions>(() => ({
    onWhy: t0 => setWhy({ open: true, postId: String(t0.id) }),
    onNotInterested: t0 => setNotInterested(t0),
    onHide: t0 => { void sendFeedback(t0, 'HIDE', 'POST', undefined, 'Post hidden', true) },
    onShowFewer: t0 => { void sendFeedback(t0, 'SHOW_FEWER', 'POST', undefined, "We'll show fewer posts like this", false) },
    onMuteFriend: async (_t0, friend) => {
      try {
        await api.feed.muteFriendActivity(friend.id)
        toast.info(`Muted friend activity from ${friend.name}`, {
          label: 'Undo',
          onPress: () => { api.feed.unmuteFriendActivity(friend.id).catch((e: any) => toast.error(errorText(e))) },
        })
      } catch (e) {
        toast.error(errorText(e))
      }
    },
  }), [sendFeedback])

  const onPressAuthor = useEvent((id: string) => router.push(`/u/${id}`))
  const onPressTag = useEvent((tag: string) => router.push(`/tags/${tag}`))
  const onPressMention = useEvent((h: string) => router.push(`/u/${h}`))
  const onToggleMute = useEvent(() => setMuted(m => !m))
  /* Id-taking so every row shares this ONE function; FeedCard closes it over
     its own id. */
  const refetchPost = useEvent((id: string) => api.posts.get(id))
  /* The fresh row carries its own id, so the patch needs no per-row closure. */
  const onModerationCleared = useEvent((fresh: any) => {
    feed.patch(String(fresh.id), prev => ({ ...prev, ...fresh } as FeedItem))
  })
  const onFollowSuggestion = useEvent((s: SuggestedAccount) => sugg.follow(s))
  const onDismissSuggestion = useEvent((s: SuggestedAccount) => sugg.dismiss(s))
  const onProfileSuggestion = useEvent((s: SuggestedAccount) => suggActions.openProfile(s))
  const onStorySuggestion = useEvent((s: SuggestedAccount) => suggActions.openStory(s))
  const onMoreSuggestion = useEvent((s: SuggestedAccount) => suggActions.openMore(s))
  const onSeeAllSuggestions = useEvent(() => router.push('/suggestions'))
  const onClosePymk = useEvent(() => { markPymkShown(); setPymkClosed(true) })
  const onPressResearchTile = useEvent((r: ResearchRailItem) => router.push(`/research/${r.id}`))
  const onSeeAllResearch = useEvent(() => router.push('/research'))
  const onPressOpenQuestion = useEvent((q: OpenQuestionItem) => router.push(`/qna/${q.id}`))
  const onSeeAllQna = useEvent(() => router.push('/qna'))
  const onSeeAllTags = useEvent(() => router.push('/tags'))
  const onFindPeople = useEvent(() => router.push('/suggestions'))

  /* Recreated only when a value a row actually renders moves (mute, follow
     set, band payloads) — everything else in here is stable. The active video
     is deliberately NOT here: each row subscribes to its own flag inside
     FeedCardRow, so a hand-off re-renders two rows, not the list. */
  const renderItem = React.useCallback(({ item }: { item: FeedRow }) => {
    if (item.kind === 'REELS_UNIT') {
      return (
        <View style={[feedPlate, styles.band, plateColors(c)]}>
          <ReelsUnit
            reels={(item as any).reels}
            onOpen={(reel, all) => openReelIn(router, all, reel, { src: 'for-you' })}
            onSeeAll={() => router.navigate('/(app)/(tabs)/reels' as any)}
          />
        </View>
      )
    }
    if (item.kind === 'PYMK') {
      const strip = item.strip ?? 0
      return (
        <View style={styles.band}>
          <SuggestionStrip
            items={suggItems.slice(strip * STRIP_CARDS, (strip + 1) * STRIP_CARDS)}
            loading={strip === 0 && pymkLoading}
            onSeeAll={onSeeAllSuggestions}
            onClose={strip === 0 ? onClosePymk : undefined}
            onOpenProfile={onProfileSuggestion}
            onOpenStory={onStorySuggestion}
            onFollow={onFollowSuggestion}
            onDismiss={onDismissSuggestion}
            onMore={onMoreSuggestion}
          />
        </View>
      )
    }
    if (item.kind === 'RESEARCH_RAIL') {
      return (
        <View style={styles.band}>
          <ResearchRail items={researchShelf} onPressItem={onPressResearchTile} onSeeAll={onSeeAllResearch} />
        </View>
      )
    }
    if (item.kind === 'QNA_BAND') {
      return (
        <View style={styles.band}>
          <QnaBand questions={openQuestions} onPressQuestion={onPressOpenQuestion} onSeeAll={onSeeAllQna} />
        </View>
      )
    }
    if (item.kind === 'TRENDING') {
      return (
        <View style={styles.band}>
          <TrendingBand tags={trends} onPressTag={onPressTag} onSeeAll={onSeeAllTags} />
        </View>
      )
    }
    if (item.kind === 'EMPTY_NOTE') {
      return (
        /* On the plate like everything else — an empty state adrift on the
           clay ground reads as a row that failed to draw. */
        <View style={[feedPlate, styles.band, styles.note, plateColors(c)]}>
          {emptyKind === 'degraded' ? (
            <ErrorState compact error={DEGRADED_ERROR} title={EMPTY_COPY.degraded.title} onRetry={() => { void reloadFeed() }} />
          ) : emptyKind === 'following' ? (
            <EmptyState
              compact
              icon="people"
              title={`${EMPTY_COPY.following.title}.`}
              message={EMPTY_COPY.following.message}
              actionLabel={EMPTY_COPY.following.action}
              onAction={onFindPeople}
            />
          ) : (
            <EmptyState
              compact
              icon="sparkle"
              title={EMPTY_COPY.quiet.title}
              message={EMPTY_COPY.quiet.message}
              actionLabel={EMPTY_COPY.quiet.action}
              onAction={() => { void refreshFeed() }}
            />
          )}
        </View>
      )
    }
    return (
      <View style={styles.band}>
        <FeedCardRow
          item={item}
          followed={followed.has(String((item as any).author))}
          requested={requested.has(String((item as any).author))}
          onFollow={onFollow}
          onLike={onLike}
          onLikeLongPress={onLikeLongPress}
          onPressSocial={onPressSocial}
          onSave={onSave}
          onSaveLongPress={onSaveLongPress}
          onShare={onShare}
          onComment={onComment}
          onMenu={onMenu}
          onPress={openItem}
          onPressAuthor={onPressAuthor}
          onPressTag={onPressTag}
          onPressMention={onPressMention}
          muted={muted}
          onToggleMute={onToggleMute}
          refetch={item.kind === 'POST' || !item.kind ? refetchPost : undefined}
          onModerationCleared={onModerationCleared}
        />
      </View>
    )
  }, [
    c,
    suggItems, pymkLoading, followed, requested, muted, openItem,
    researchShelf, openQuestions, trends,
    onFollowSuggestion, onDismissSuggestion, onProfileSuggestion, onStorySuggestion, onMoreSuggestion, router,
    onSeeAllSuggestions, onClosePymk, onFollow, onLike, onLikeLongPress, onPressSocial, onSave, onSaveLongPress,
    onShare, onComment, onMenu, onPressAuthor, onPressTag,
    onPressMention, onToggleMute, refetchPost, onModerationCleared,
    onPressResearchTile, onSeeAllResearch, onPressOpenQuestion, onSeeAllQna,
    onSeeAllTags, onFindPeople, emptyKind, reloadFeed, refreshFeed,
  ])

  if (gate === 'deny') {
    return (
      <Screen background="sunken">
        <Header title="Home" />
        <EmptyState
          icon="person"
          title="Sign in to see your feed"
          message="The home feed is built from the people you follow."
          actionLabel="Sign in"
          onAction={() => router.replace('/sign-in')}
        />
      </Screen>
    )
  }

  /* The skeleton shows until the first page lands. */
  const firstLoad = loading && !items.length

  const body = firstLoad ? (
    <View style={{ paddingTop: headerH }}><FeedSkeleton /></View>
  ) : error && !items.length ? (
    <View style={{ paddingTop: headerH }}>
      <ErrorState error={error} onRetry={() => { void feed.reload() }} />
    </View>
  ) : (
    <AnimatedFlashList
      ref={listRef}
      data={rows}
      keyExtractor={keyExtractor}
      getItemType={getItemType}
      renderItem={renderItem}
      onScroll={onScroll as any}
      scrollEventThrottle={16}
      onEndReached={feed.loadMore}
      /* Perf spec §4.2: fetch the next page ~1.5 screens before the end, not
         when the reader is already at it. usePaged ignores a call while a
         page is in flight, so the earlier trigger cannot double-fetch. */
      onEndReachedThreshold={1.5}
      /* Startup mark: the list has laid out its first items. */
      onLoad={onFeedListLoad}
      viewabilityConfig={viewabilityConfig}
      onViewableItemsChanged={onViewableItemsChanged as any}
      /* 350, not more: every prebuilt card in the window decodes its images
         up front, and this list is media-heavy. */
      drawDistance={350}
      contentContainerStyle={listPad}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            /* The single most-repeated gesture in the app confirms itself —
               fireHaptic already sits behind the haptics preference. */
            fireHaptic('light')
            setNewPosts(0)
            void feed.refresh()
            pullDiscovery()
            /* The recompute is 202/async, so the re-read is deliberately late
               rather than chained onto its (empty) response. */
            api.posts.recomputeSuggestions().catch(() => {})
            /* Rebuilds the server's cached list too (it otherwise lives six hours). */
            if (pymkAllowed && !pymkClosed) void sugg.reload({ refresh: true })
          }}
          progressViewOffset={headerH}
          tintColor={c.textMuted}
          colors={[c.accent]}
          progressBackgroundColor={c.surface}
        />
      }
      /* The component, not an element — see FeedListHeader. */
      ListHeaderComponent={FeedListHeader}
      ListFooterComponent={
        <ListFooter
          loading={loadingMore}
          error={items.length ? error : null}
          onRetry={feed.loadMore}
          done={done}
          doneLabel="You're all caught up"
        />
      }
    />
  )

  /* Facebook-style (owner, 2026-12-26): a white page of square full-width rows, each ending in a slim solid grey
     bar (feed/plate.ts). The ground is white so the dateline and composer read as one top block. */
  return (
    <Screen background="plain">
      {body}

      <Header
        floating
        border={false}
        actionSurface="soft"
        titleNode={
          /* The wordmark reads as the masthead, and the mark IS its first
             letter (ui/Wordmark) — Lora carries "ikmah Web" from there. Alone
             on its row: the tabs moved to their own full-width row below,
             which is what gives all three room to breathe on a phone. */
          <Wordmark size={22} color={c.text} onPress={backToTop} style={styles.wordmark} />
        }
        /* Creating lives in the FAB. The header carries the bell. */
        actions={[
          { icon: 'bell', label: 'Notifications', onPress: () => router.push('/notifications'), badge: notificationUnread || null },
        ]}
        below={
          <>
            <View style={styles.segRow}>
              <SegmentedControl<HomeTab>
                options={HOME_TAB_OPTIONS as { value: HomeTab; label: string }[]}
                value={tab}
                onChange={pickTab}
              />
            </View>
            <Animated.View style={[styles.hairline, { backgroundColor: c.separator }, hairline]} />
          </>
        }
      />

      <NewPostsPill visible={newPosts > 0} count={newPosts} onPress={showNew} top={headerH} />

      <ScrollAwareFab shown={fabShown} />

      {suggActions.sheets}

      <PostMenuSheet
        visible={menu.open}
        onClose={closeMenu}
        post={menu.target}
        viewerId={user?.id}
        onSave={target => { void toggleSave({ id: target.id, saved: target.saved } as any) }}
        onDeleted={id => feed.remove(String(id))}
        feed={feedMenu}
      />

      <WhySeeingThisSheet
        visible={why.open}
        postId={why.postId}
        contentType={why.contentType}
        onClose={() => setWhy(w => ({ ...w, open: false }))}
      />

      <ActionSheet
        visible={!!itemMenu}
        onClose={() => setItemMenu(null)}
        title={itemMenu?.contentType === 'RESEARCH' ? 'This paper' : 'This question'}
        actions={itemMenu ? [
          {
            label: tr(itemMenu.contentType === 'RESEARCH' ? 'feedCard.editPaper' : 'feedCard.editQuestion'),
            icon: 'edit',
            hidden: !ownItem,
            onPress: () => router.push((itemMenu.contentType === 'RESEARCH' ? `/research/${itemMenu.id}/edit` : `/qna/${itemMenu.id}/edit`) as any),
          },
          { label: 'Why am I seeing this?', icon: 'info', onPress: () => setWhy({ open: true, postId: itemMenu.id, contentType: itemMenu.contentType }) },
          { label: 'Not interested', icon: 'minus', hidden: ownItem, onPress: () => setNotInterested(itemMenu as any) },
          { label: 'Show fewer like this', icon: 'down', hidden: ownItem, onPress: () => { void sendFeedback(itemMenu as any, 'SHOW_FEWER', 'POST', undefined, "We'll show fewer like this", false) } },
          { label: 'Hide', icon: 'eyeOff', hidden: ownItem, onPress: () => { void sendFeedback(itemMenu as any, 'HIDE', 'POST', undefined, 'Hidden', true) } },
          {
            label: tr(itemMenu.contentType === 'RESEARCH' ? 'feedCard.deletePaper' : 'feedCard.deleteQuestion'),
            icon: 'trash',
            destructive: true,
            hidden: !ownItem,
            onPress: () => setDeleteItem({ id: itemMenu.id, contentType: itemMenu.contentType }),
          },
        ] : []}
      />

      <ConfirmSheet
        visible={!!deleteItem}
        onClose={() => { if (!deletingItem) setDeleteItem(null) }}
        title={tr(deleteItem?.contentType === 'RESEARCH' ? 'feedCard.deletePaperTitle' : 'feedCard.deleteQuestionTitle')}
        message={tr(deleteItem?.contentType === 'RESEARCH' ? 'feedCard.deletePaperBody' : 'feedCard.deleteQuestionBody')}
        confirmLabel={tr('feedCard.delete')}
        destructive
        loading={deletingItem}
        onConfirm={() => { void deleteOwnItem() }}
      />

      <ActionSheet
        visible={!!notInterested}
        onClose={() => setNotInterested(null)}
        title="Not interested"
        subtitle="Tell us why, so your feed can learn"
        actions={notInterested ? [
          { label: `Not interested in ${notInterested._author?.full || 'this author'}`, icon: 'person', onPress: () => { void sendFeedback(notInterested, 'NOT_INTERESTED', 'AUTHOR', 'NOT_INTERESTED_AUTHOR', "Got it — you'll see less from them", true) } },
          { label: "I've seen this too often", icon: 'history', onPress: () => { void sendFeedback(notInterested, 'NOT_INTERESTED', 'POST', 'SEEN_TOO_OFTEN', 'Post hidden', true) } },
          { label: 'Just not for me', icon: 'minus', onPress: () => { void sendFeedback(notInterested, 'NOT_INTERESTED', 'POST', 'OTHER', 'Post hidden', true) } },
        ] : []}
      />
    </Screen>
  )
}

/* ---------------------------------------------------------
   One feed card. `isActiveVideo` is read here via a per-key
   subscription instead of arriving as a renderItem prop, so
   the active-video hand-off wakes exactly the row losing the
   flag and the row gaining it. Everything else passes through
   untouched, which keeps FeedCard's React.memo effective.
   --------------------------------------------------------- */
function FeedCardRow(props: Omit<FeedCardProps, 'isActiveVideo'>) {
  const isActiveVideo = useIsActiveVideo(String(props.item.id))
  return <FeedCard {...props} isActiveVideo={isActiveVideo} />
}

/* ---------------------------------------------------------
   The FAB, driven straight from the scroll worklet.

   ComposeFab's `visible` prop is React state, and flipping
   state from inside an active scroll gesture re-renders the
   whole screen at the worst possible moment. So the FAB stays
   mounted as always-visible and this wrapper replays its tuck
   (fade, shrink, drop) from the shared value on the UI thread.
   pointerEvents rides the animated style so a hidden FAB
   swallows no taps; the chooser Sheet is a Modal, so the
   wrapper's opacity never touches it.
   --------------------------------------------------------- */
function ScrollAwareFab({ shown }: { shown: SharedValue<number> }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { width: winW, height: winH } = useWindowDimensions()

  /* The wrapper spans the screen (so ComposeFab's own absolute placement
     still lands where it always did), which means the scale needs an explicit
     origin at the FAB's centre — 16 edge inset + half of the 56 button,
     mirrored under RTL where flex-end puts the button on the left. */
  const originX = t.isRTL ? 44 : winW - 44
  const originY = winH - (insets.bottom + t.layout.tabBarHeight + 14 + 28)

  const anim = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ scale: 0.7 + shown.value * 0.3 }, { translateY: (1 - shown.value) * 24 }],
    pointerEvents: shown.value > 0.5 ? ('box-none' as const) : ('none' as const),
  }))

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [originX, originY, 0] }, anim]}>
      <ComposeFab />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  /* THE COLUMN. Every row is a full-bleed plate (feed/plate.ts) and the only
     ground the feed shows is the seam between two of them — no side margins,
     because the content is worth more than the frame around it. The band owns
     the seam and nothing else, so renderItem's deps stay untouched. */
  band: {},   // the seam is painted by each row's plate (plate.ts), never a margin
  /* The story tray's plate: the rail brings its own side padding. */
  tray: { paddingVertical: space.sm2 },
  note: { paddingVertical: space.sm },
  /* The tracking lives inside the lockup now, so this is only its seat. */
  wordmark: { paddingVertical: space.xxs },
  /* 2 + the control's 40 + 10 = SEG_ROW_H. Change them together. */
  segRow: { paddingHorizontal: space.md2, paddingTop: space.xxs, paddingBottom: space.sm2 },
  hairline: { height: StyleSheet.hairlineWidth },
})

/** A copy of `set` with `id` present or absent. */
function withMember(set: Set<string>, id: string, on: boolean): Set<string> {
  if (set.has(id) === on) return set
  const next = new Set(set)
  if (on) next.add(id)
  else next.delete(id)
  return next
}

/* One route, two screens: a person without an account gets the public one (guest mode). */
export default guestBranch(HomeScreen, GuestHomeRoute)
