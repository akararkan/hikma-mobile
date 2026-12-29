/* =========================================================
   One full-screen reel.

   Pure presentation: every write is a callback, so the same
   card drives the tab, a deep link and a sound's continuation
   list without knowing which it is in.

   Three things here are load-bearing and easy to get wrong:

   1. A feed row carries NO audio and NO overlay — those only
      arrive with GET /posts/{id}. So the sound ticker and the
      overlay layer FADE IN a beat after playback starts rather
      than popping, and neither may ever gate the frame.
   2. The double-tap is LIKE, never unlike. A mis-tap that
      silently removes a like the user meant to keep is the one
      gesture failure people never forgive.
   3. THE PAGER RECYCLES THIS COMPONENT. FlashList v2 reuses a
      cell's React subtree for a different row (that is what
      keeps the VideoView and the two audio players off the
      per-swipe mount path), so every piece of local state —
      `expanded`, the chrome opacity, the long-press latch —
      has to be reset on `post.id`. A shared value left at 0 by
      a gesture that was interrupted by a page turn would make
      the next reel's chrome invisible and still tappable.

   Layout note: everything bottom-anchored is offset by
   `bottomInset` (tab bar + safe area, or just the safe area on
   the deep link), and the bottom scrim is sized from it so the
   action rail never floats over a bright frame unprotected.
   ========================================================= */
import { isRedactedText } from '@/features/moderation'
import { MODERATION_COPY, isHeld, isRemoved } from '@/features/moderation/services/moderationLabels'
import { SQUARE_STYLE, useSquareCorners, useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import { Avatar, AvatarStack, Icon, Text, Touchable, fireHaptic, toast } from '@/shared/ui'
import { LimitedText } from '@/features/textmod'
import { useHeadline } from '@/features/feeds/services/feedText'
import { type ImageLoadEventData } from 'expo-image'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { LinearGradient } from 'expo-linear-gradient'
import { VideoView, type VideoPlayer } from 'expo-video'
import { registerPipView } from '@/features/reels/components/pip'
import { toggleCaptionTranslation, useCaptionTranslation } from '@/features/reels/components/captionTranslations'
import React from 'react'
import { ActivityIndicator, BackHandler, Linking, ScrollView, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
    FadeIn, FadeOut, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated'
import { ModerationBadge } from '@/features/reels/components/ModerationBadge'
import { ReelActionRail } from '@/features/reels/components/ReelActionRail'
import { translateCaption } from '@/features/reels/components/reelActions'
import {
  captionDir, captionNeedsMore, captionPreview, drawnRun, isCreditLine, isTagLine, paragraphDir, paragraphsOf, safeLinkUrl, splitCaption,
} from '@/features/reels/lib/captionText'
import { ReelIdentity } from '@/features/reels/components/ReelIdentity'
import { fillText, reelText } from '@/features/reels/lib/viewerStrings'
import { captionDateTime, displayNameOf, handleRun, fullPublishDate, truncateGraphemes, viewerLang } from '@/features/reels/lib/viewerText'
import { commentsOffOf, likeCountHiddenOf, ownerStateOf, viewerOf } from '@/features/reels/components/viewerFields'
import { ReelOverlayLayer, type OverlayDoc } from '@/features/reels/components/ReelOverlayLayer'
import { ReelProgressBar } from '@/features/reels/components/ReelProgressBar'
import { CLOCK_ROW_H, RAIL_EXTENT, railBottomFor } from '@/features/reels/lib/reelChrome'
import { SoundTicker } from '@/features/reels/components/SoundTicker'
import { reelTelemetry } from '@/features/reels/components/reelEvents'
import { PLATE_GRADIENT, STAGE, TEXT_SHADOW } from '@/features/reels/components/skin'
import { useStillReelDriver, videoTransport, type Transport } from '@/features/reels/components/transport'
import { clipUrlOf, isStillReel, type ViewPost } from '@/features/reels/components/types'
import { useReelAudioNative } from '@/features/reels/components/useReelAudioNative'
import type { ClipStatus } from '@/features/reels/components/useReelPlayerPool'

export interface ReelCardProps {
  post: ViewPost
  /** Index in the pager — only the retry command needs the slot identity. */
  pageIndex: number
  active: boolean
  width: number
  height: number
  player: VideoPlayer | null
  clipStatus: ClipStatus
  onRetryClip: (index: number) => void
  overlayDoc: OverlayDoc | null
  soundCover?: string | null
  muted: boolean
  /** Screen-level pause: blur, background, an open sheet, or a tap. */
  paused: boolean
  isFollowing: boolean | null
  isMine: boolean
  signedIn: boolean
  bottomInset: number
  /** The clip (or the still's synthetic clock) reached its end — the pager
   *  answers by turning the page. Auto-advance, the reel grammar. */
  onEnded: (pageIndex: number) => void
  onTogglePlay: () => void
  onLike: (postId: string) => void
  /** Holding the heart: the fired heart. */
  onFire?: (postId: string) => void
  onSave: (postId: string) => void
  onShare: (postId: string) => void
  onComments: (postId: string) => void
  onMore: () => void
  onFollow: (authorId: string) => void
  /** "Requested" pill tapped — withdraw the pending request (private account). */
  onCancelRequest?: (authorId: string) => void
  onAuthor: (authorId: string) => void
  onTag: (tag: string) => void
  onMention: (handle: string) => void
  onSound: (postId: string) => void
  onCopySound: (postId: string) => void
  /** Server `author.followState` (or the pager's REQUESTED) — drives the pill. */
  followState?: string | null
  /** Clear display (§5.1 P2): chrome hidden; a tap brings it back. */
  cleanDisplay?: boolean
  onExitClean?: () => void
  /** Long-press quick menu (§6): Not interested · Save · Copy link · Speed · Clear display. */
  onQuickMenu?: (postId: string) => void
  /** Own published reel → the Insights chip (§8). */
  onInsights?: (postId: string) => void
  /** Own rejected reel → Appeal (§8). */
  onAppeal?: (postId: string) => void
  /** Comments are off — explain instead of opening (§11 #15). */
  onCommentsOff?: () => void
  /** Long-press on Save → collections (§5.6, P2). */
  onSaveLongPress?: (postId: string) => void
  /** Repeated playback failures — move on without waiting for auto-scroll (§11 #20). */
  onSkip?: (pageIndex: number) => void
  /** Screen-reader custom actions (§10). */
  onNext?: () => void
  onPrevious?: () => void
  /** Playback speed (§5.1 P2) — applied to the active clip only. */
  speed?: number
  /** Captions on (§5.1 P2): pick the HLS subtitle rendition in the viewer's language. */
  captions?: boolean
  /** Enter picture in picture automatically when the app backgrounds (P3, opt-in). */
  autoPip?: boolean
}

const RATIO_FALLBACK = { w: 9, h: 16 }

/* The rail's own height and where it sits above the clock chip come from
   reelChrome (one source, unit-tested) — the clock used to be drawn over the
   More button because the two were placed independently. */

export const ReelCard = React.memo(function ReelCard(props: ReelCardProps) {
  const {
    post, pageIndex, active, width, height, player, clipStatus, onRetryClip, overlayDoc, soundCover,
    muted, paused, isFollowing, isMine, signedIn, bottomInset, onEnded,
    onTogglePlay, onLike, onFire, onSave, onShare, onComments, onMore, onFollow, onCancelRequest,
    onAuthor, onTag, onMention, onSound, onCopySound,
    followState, cleanDisplay, onExitClean, onQuickMenu, onInsights, onAppeal, onCommentsOff,
    onSaveLongPress, onSkip, onNext, onPrevious, speed = 1, captions = false, autoPip = false,
  } = props

  const t = useTheme()
  const square = useSquareCorners()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const v = viewerOf(post)
  const ownerState = isMine ? ownerStateOf(post) : null
  const still = isStillReel(post)
  const held = isMine && isHeld(post)
  const removed = isMine && isRemoved(post)
  const playing = active && !paused && !removed
  /* "Translate caption" (More sheet): the translation replaces the caption until "Show original". */
  const translation = useCaptionTranslation(post.id)

  /* ---- transport ---- */
  const stillDriver = useStillReelDriver(6, active && still)
  const clipTransport = React.useMemo<Transport | null>(
    () => (player ? videoTransport(player) : null),
    [player],
  )
  const transport = still ? stillDriver : clipTransport

  /* ---- telemetry ---------------------------------------------------------
     The pager opens and closes the reel; the card, which owns the transport,
     reports what actually played: the state, the 25/50/75 marks, every loop. */
  React.useEffect(() => {
    if (!active || !transport) return
    const offTime = transport.onTime((time, duration) => reelTelemetry.tick(post.id, time, duration))
    const offLoop = transport.onEnded(() => reelTelemetry.loop(post.id))
    return () => { offTime(); offLoop() }
  }, [active, transport, post.id])
  React.useEffect(() => {
    if (active) reelTelemetry.playing(post.id, playing, muted)
  }, [active, playing, muted, post.id])

  /* A stall is the picture stopping while the viewer still WANTS it to play:
     `playing` (the intent) stays true but the transport reports not-playing.
     A pause by the user flips the intent first, so it never counts. The
     length is reported when the picture resumes — telemetry only, the server
     keeps it out of preference learning. The intent is mirrored into a ref in
     an effect so the listener reads the latest value without being rebuilt. */
  const wantPlayRef = React.useRef(false)
  React.useEffect(() => { wantPlayRef.current = playing }, [playing])
  React.useEffect(() => {
    if (!active || !transport || still) return
    let stalledSince: number | null = null
    /* Start-up is not a stall: nothing counts until the clip has really
       played once. */
    let hasPlayed = false
    const off = transport.onPlayingChange(isPlaying => {
      if (!isPlaying) {
        if (hasPlayed && wantPlayRef.current && stalledSince == null) stalledSince = Date.now()
      } else if (!hasPlayed) {
        hasPlayed = true
      } else if (stalledSince != null) {
        reelTelemetry.stall(post.id, Date.now() - stalledSince)
        stalledSince = null
      }
    })
    return off
  }, [active, transport, still, post.id])

  /* "Sara and 2 others you follow liked this" — only ever what friends DID to
     the reel, never that they watched it (the server never stores that). */
  const headline = useHeadline()
  const friendLine = headline(post._reel?.social?.headline)
  const friendActors: { id: string; name: string; avatarUrl: string | null }[] =
    (post._reel?.social?.actors || []).map((a: any) => ({ id: a.id, name: a.name, avatarUrl: a.avatar }))

  /* Item-first actions let ReelPager hand every card the same stable command.
     Without this boundary, a status tick minted eight closures per mounted
     page and made React.memo on the player-facing rows ineffective. */
  const retryClip = React.useCallback(() => onRetryClip(pageIndex), [onRetryClip, pageIndex])
  const likePost = React.useCallback(() => onLike(post.id), [onLike, post.id])
  const firePost = React.useMemo(() => (onFire ? () => onFire(post.id) : undefined), [onFire, post.id])
  const savePost = React.useCallback(() => onSave(post.id), [onSave, post.id])
  const sharePost = React.useCallback(() => onShare(post.id), [onShare, post.id])
  const openComments = React.useCallback(() => onComments(post.id), [onComments, post.id])
  const openAuthor = React.useCallback(() => onAuthor(post.author), [onAuthor, post.author])
  const followAuthor = React.useCallback(() => onFollow(post.author), [onFollow, post.author])
  const cancelRequest = React.useCallback(() => onCancelRequest?.(post.author), [onCancelRequest, post.author])
  const openSound = React.useCallback(() => onSound(post.id), [onSound, post.id])
  const copySound = React.useCallback(() => onCopySound(post.id), [onCopySound, post.id])

  React.useEffect(() => {
    if (!still) return
    if (playing) stillDriver.play()
    else stillDriver.pause()
  }, [still, playing, stillDriver])

  /* Playback speed (§5.1 P2) on the ACTIVE clip only; a neighbour that slides
     in starts at the viewer's speed the moment it becomes active. */
  React.useEffect(() => {
    if (!player || still) return
    setPlaybackRate(player, active ? speed : 1)
  }, [player, active, speed, still])

  /* Captions (§5.1 P2, §10): the HLS master carries SUBTITLES renditions when
     the creator added tracks; pick the viewer's language, else the first.
     Re-applied when the track list arrives (it lands after the manifest). */
  React.useEffect(() => {
    if (!player || still || !active) return
    const apply = () => selectSubtitles(player, captions, lang)
    apply()
    const sub = player.addListener('availableSubtitleTracksChange', apply)
    return () => sub.remove()
  }, [player, still, active, captions, lang])

  /* ---- auto-advance ----
     Only the ACTIVE page listens (the neighbours are paused; they cannot end),
     and a finger on the scrub line vetoes the turn — dragging to the very end
     means "show me the last frame", not "leave". A paused reel cannot fire
     either: no playback, no playToEnd. The pager itself declines the advance
     under a screen reader and on the last page (ReelPager.advanceFrom). */
  const scrubbingRef = React.useRef(false)
  /* A page turn can interrupt a scrub mid-gesture, and this card is recycled
     for another reel — a stale `true` would silently veto every auto-advance
     the recycled card ever hosts. An effect (not the render-phase reset the
     visual state uses below): a ref paints nothing, and effects run long
     before the next clip could possibly end. */
  React.useEffect(() => { scrubbingRef.current = false }, [post.id])
  React.useEffect(() => {
    if (!active || !transport) return
    return transport.onEnded(() => {
      if (!scrubbingRef.current) onEnded(pageIndex)
    })
  }, [active, transport, onEnded, pageIndex])

  const { failed: soundFailed } = useReelAudioNative({
    transport,
    videoPlayer: still ? null : player,
    /* Gated on `active`, not `playing`: the ±2 neighbours are mounted and their
       urls are already hydrated, so an ungated call would build two native
       players per off-screen page and start pulling bytes for audio nobody can
       hear. useAudioPlayer keys on the source, so a null collapses to the
       sourceless singleton and the real player is built the moment the page
       lands — which is the same beat the hydration read arrives on anyway. */
    soundUrl: active ? post.soundUrl : null,
    voiceUrl: active ? post.voiceoverUrl : null,
    srcKey: post.id,
    muted,
    playing,
  })

  /* ---- media intrinsics + caption state, keyed to the reel ----
     Derived-state reset in the RENDER phase: a recycled cell arrives carrying
     the previous reel's values, and resetting them in effects painted one
     wrong frame and double-rendered this full-screen card on every page turn
     (it is also the set-state-in-effect shape the compiler bails on). */
  const [cardState, setCardState] = React.useState(() => ({
    id: post.id, intrinsic: ratioOf(post), expanded: false, failures: 0, lastStatus: clipStatus as ClipStatus,
  }))
  if (cardState.id !== post.id) {
    setCardState({ id: post.id, intrinsic: ratioOf(post), expanded: false, failures: 0, lastStatus: clipStatus })
  } else if (cardState.lastStatus !== clipStatus) {
    /* Count every transition INTO error for this reel: Retry → error again is
       a second failure. Three and the card moves on (§11 #20). */
    setCardState(s => ({ ...s, lastStatus: clipStatus, failures: clipStatus === 'error' ? s.failures + 1 : s.failures }))
  }
  const intrinsic = cardState.intrinsic
  const expanded = cardState.expanded
  /* While the glass caption panel is up, the chrome beneath it fades out (the same words would otherwise be drawn twice). */
  const captionOpen = active && expanded
  const setExpanded = React.useCallback((v: boolean) => {
    setCardState(s => (s.expanded === v ? s : { ...s, expanded: v }))
  }, [])
  /* A slow start shows the poster at once and a small spinner only after a
     beat (§6 slow network) — a spinner on every fast start is noise. */
  const [slowFor, setSlowFor] = React.useState<string | null>(null)
  const loading = active && !still && clipStatus === 'loading'
  React.useEffect(() => {
    if (!loading) return
    const id = setTimeout(() => setSlowFor(post.id), 650)
    return () => clearTimeout(id)
  }, [loading, post.id])
  const showSpinner = loading && slowFor === post.id

  const giveUp = active && !still && clipStatus === 'error' && cardState.failures >= 3
  React.useEffect(() => {
    if (!giveUp || !onSkip) return
    const id = setTimeout(() => onSkip(pageIndex), 1400)
    return () => clearTimeout(id)
  }, [giveUp, onSkip, pageIndex])

  const onImageLoad = React.useCallback((e: ImageLoadEventData) => {
    const s = e?.source
    if (s?.width && s?.height) setCardState(prev => ({ ...prev, intrinsic: { w: s.width, h: s.height } }))
  }, [])

  /* ---- chrome + gestures ---- */
  const chrome = useSharedValue(1)
  const playGlyph = useSharedValue(0)
  /* The burst lives entirely on shared values — position included — so a
     double-tap never costs the card a React render mid-playback. */
  const burst = useSharedValue(0)
  const burstFade = useSharedValue(0)
  const burstX = useSharedValue(0)
  const burstY = useSharedValue(0)

  /* A recycled cell arrives carrying the previous reel's gesture state: the
     chrome opacity (a scrub cut short by a page turn) and a heart mid-flight
     must not land on the next reel. Only SHARED VALUES reset here (writing
     them during render is illegal); React state resets in the keyed block. */
  React.useEffect(() => {
    chrome.set(1)
    burst.set(0)
    burstFade.set(0)
  }, [post.id, chrome, burst, burstFade])

  const showChrome = React.useCallback((visible: boolean) => {
    chrome.set(withTiming(visible ? 1 : 0, { duration: t.ms(200) }))
  }, [chrome, t])

  const flashPlayGlyph = React.useCallback(() => {
    playGlyph.set(1)
    playGlyph.set(withDelay(t.ms(600), withTiming(0, { duration: t.ms(220) })))
  }, [playGlyph, t])

  const tapPlay = React.useCallback(() => {
    /* In clear-display mode a tap brings the buttons back instead of pausing —
       the viewer asked for a clean frame, not for a frozen one. */
    if (cleanDisplay) { onExitClean?.(); return }
    /* An open caption folds first (Instagram): the tap was meant for the text, not for the video. */
    if (captionOpen) { setExpanded(false); return }
    fireHaptic('light')
    flashPlayGlyph()
    onTogglePlay()
  }, [flashPlayGlyph, onTogglePlay, cleanDisplay, onExitClean, captionOpen, setExpanded])

  const doubleLike = React.useCallback((x: number, y: number) => {
    /* Spring in under the finger, hold a beat, float up and fade. Reduced
       motion cuts the burst — the rail's heart fill is the confirm. */
    if (!t.prefs.reducedMotion) {
      burstX.set(x - 44)
      burstY.set(y - 44)
      burst.set(0)
      burstFade.set(0)
      burst.set(withSpring(1, t.motion.spring))
      burstFade.set(withDelay(t.ms(300), withTiming(1, { duration: t.ms(480) })))
    }
    fireHaptic('light')
    /* LIKE only (§5.3): an already-liked reel only gets the animation — a
       stray second tap never removes a like the viewer meant to keep. */
    if (!post.liked) likePost()
  }, [burst, burstFade, burstX, burstY, t, post.liked, likePost])

  const openQuick = React.useCallback(() => {
    fireHaptic('medium')
    onQuickMenu?.(post.id)
  }, [onQuickMenu, post.id])

  /* The profile swipe follows the reading direction: toward the info block's
     side is "back", away from it (where the creator line points) opens the
     profile — left in LTR, right in RTL. The laid-out direction is the
     theme's: the app root declares it (UI-M-001), so I18nManager — which only
     flips after a native restart — no longer describes what the finger sees. */
  const rtl = t.isRTL

  /* ONE composed gesture per (handler set), not one per render. GestureDetector
     diffs by handler identity and re-registers the whole config with the native
     module when it changes. */
  const gesture = React.useMemo(() => {
    const singleTap = Gesture.Tap()
      .maxDuration(260)
      .onEnd((_e, ok) => { if (ok) runOnJS(tapPlay)() })

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDelay(220)
      .onEnd((e, ok) => { if (ok) runOnJS(doubleLike)(e.x, e.y) })

    const longPress = Gesture.LongPress()
      /* 400ms with a hard 8px cap: a finger that rests on the caption for a
         beat and then drags must page the list, not open the menu. */
      .minDuration(400)
      .maxDistance(8)
      .onStart(() => { runOnJS(openQuick)() })

    const sideSwipe = Gesture.Pan()
      .activeOffsetX([-38, 38])
      .failOffsetY([-16, 16])
      .onEnd(e => {
        if (rtl ? e.translationX > 70 : e.translationX < -70) runOnJS(openAuthor)()
      })

    return Gesture.Race(sideSwipe, Gesture.Exclusive(doubleTap, longPress, singleTap))
  }, [tapPlay, doubleLike, openQuick, openAuthor, rtl])

  const chromeStyle = useAnimatedStyle(() => ({ opacity: chrome.value }))
  const playStyle = useAnimatedStyle(() => ({
    opacity: playGlyph.value,
    transform: [{ scale: 0.82 + playGlyph.value * 0.18 }],
  }))
  const burstStyle = useAnimatedStyle(() => ({
    opacity: burst.value * (1 - burstFade.value),
    transform: [
      { translateX: burstX.value },
      { translateY: burstY.value - burstFade.value * 16 },
      { scale: 0.2 + burst.value * 1.05 },
    ],
  }))

  /* ---- media ---- */
  const clip = clipUrlOf(post)
  const poster = post.media?.[0]?.poster || null
  const errored = clipStatus === 'error'
  const metaBottom = bottomInset + 22
  const railBottom = railBottomFor(bottomInset)
  /* The scrim has to reach the TOP of the rail, not a fixed 280: on a tall
     phone the avatar and the like button sit well above a 280pt gradient and
     the only thing between a white glyph and a white frame is its shadow. */
  const scrimHeight = Math.min(height, railBottom + RAIL_EXTENT)

  /* Screen-reader custom actions (§10): next / previous / like without
     hunting for the rail. Only the active page offers them. */
  const a11yActions = active
    ? [
        { name: 'like', label: post.liked ? S.unlike : S.like },
        ...(onNext ? [{ name: 'next', label: S.nextReel }] : []),
        ...(onPrevious ? [{ name: 'previous', label: S.previousReel }] : []),
      ]
    : undefined
  const onA11yAction = (e: { nativeEvent: { actionName: string } }) => {
    const a = e.nativeEvent.actionName
    if (a === 'like') likePost()
    else if (a === 'next') onNext?.()
    else if (a === 'previous') onPrevious?.()
  }

  const handle = v.handle || post._author.handle
  const noSound = v.sound?.hasAudio === false
  const featured = v.featuredComment?.text ? v.featuredComment : null
  const ownerLabel = ownerState === 'PROCESSING' ? S.processing
    : ownerState === 'UNDER_REVIEW' ? S.underReview
    : ownerState === 'REJECTED' ? S.rejected
    : ownerState === 'SCHEDULED' ? fillText(S.scheduled, { date: fullPublishDate(v.ownerStatus?.at ?? null, lang) })
    : null

  return (
    <View
      style={{ width, height, backgroundColor: STAGE.black }}
      accessibilityActions={a11yActions}
      onAccessibilityAction={onA11yAction}
    >
      <LinearGradient
        colors={PLATE_GRADIENT}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {removed ? (
        <View style={styles.removed}>
          <Icon name="warning" size={44} color={STAGE.danger} />
          <Text variant="headline" color={STAGE.fg} align="center" style={{ marginTop: space.md }}>
            {MODERATION_COPY.removed.title}
          </Text>
          <Text variant="footnote" color={STAGE.fgMuted} align="center" style={styles.removedNote}>
            {MODERATION_COPY.removed.note}
          </Text>
        </View>
      ) : still ? (
        /* A dead still (moderation deleted the asset) shows the quiet glyph
           on the stage instead of live chrome over a bare plate. */
        <RemoteImage
          source={post.media[0].url}
          fallback="overlay"
          fallbackIcon="image"
          fallbackIconSize={32}
          fallbackLabel="Image unavailable"
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          transition={180}
          cachePolicy="memory-disk"
          recyclingKey={post.id}
          onLoad={onImageLoad}
        />
      ) : player ? (
        <>
          {/* contain, not cover: the frame shows at its own aspect on the
              plate — a reel is never crop-zoomed to fill the screen. */}
          <VideoView
            /* Only the page on screen may go into the small window (pip.ts). */
            ref={active ? (view: VideoView | null) => registerPipView(post.id, view) : undefined}
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            nativeControls={false}
            allowsVideoFrameAnalysis={false}
            allowsPictureInPicture={active}
            startsPictureInPictureAutomatically={active && autoPip}
          />
          {/* The cover, over the surface, until the decoder has a frame. A
              page turn hands this card its player mid-replace — without the
              poster the wait is a bare plate, and on a recycled cell it can
              be the PREVIOUS reel's last frame. Gone on readyToPlay; the
              retry plate draws over it on error. Same caveat as below: a
              cover that IS the video url makes no poster. */}
          {poster && poster !== clip && clipStatus !== 'readyToPlay' ? (
            <RemoteImage
              source={poster}
              fallback="hidden"
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              cachePolicy="memory-disk"
              recyclingKey={post.id}
            />
          ) : null}
        </>
      ) : poster && poster !== clip ? (
        /* Outside the player window. The cover of a REEL feed row IS its video
           url, so it only makes a poster when the hydrated read gave us a real
           image — otherwise the gradient plate stands in. */
        <RemoteImage
          source={poster}
          fallback="hidden"
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          cachePolicy="memory-disk"
          recyclingKey={post.id}
        />
      ) : null}

      {overlayDoc && !removed ? (
        <Animated.View style={StyleSheet.absoluteFill} pointerEvents="none">
          <ReelOverlayLayer
            doc={overlayDoc}
            box={{ width, height }}
            mediaW={intrinsic.w}
            mediaH={intrinsic.h}
            paused={!playing}
          />
        </Animated.View>
      ) : null}

      {/* Gesture surface sits above the media and below the chrome. */}
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} collapsable={false} />
      </GestureDetector>

      {/* Reader-only play/pause: the singleTap above is a raw gesture and
          never receives accessibility activations, so without this a reel
          had no reachable pause at all (StoryAuthorPage's zone pattern).
          Rendered BELOW the rail and chrome so their controls stay on top;
          sighted users keep the gesture, inert under a reader anyway. */}
      {t.a11y.screenReader ? (
        <Touchable
          feedback="none"
          noAutoHitSlop
          style={StyleSheet.absoluteFill}
          accessibilityLabel={playing ? S.pauseReel : S.playReel}
          onPress={onTogglePlay}
        >
          <View style={StyleSheet.absoluteFill} />
        </Touchable>
      ) : null}

      <LinearGradient
        colors={[STAGE.scrimTop, STAGE.transparent]}
        style={[styles.scrimTop, { width }]}
        pointerEvents="none"
      />
      <LinearGradient
        colors={[STAGE.transparent, STAGE.scrimBottom]}
        style={[styles.scrimBottom, { width, height: scrimHeight }]}
        pointerEvents="none"
      />

      <Animated.View style={[styles.playGlyph, square ? SQUARE_STYLE : null, playStyle]} pointerEvents="none">
        <Icon name={paused ? 'play' : 'pause'} size={38} color={STAGE.fg} filled />
      </Animated.View>

      <Animated.View style={[styles.burst, burstStyle]} pointerEvents="none">
        <Icon name="heart" size={88} color={STAGE.like} filled />
      </Animated.View>

      {showSpinner && !errored ? (
        <View style={[styles.spinner, square ? SQUARE_STYLE : null]} pointerEvents="none" accessibilityLabel={S.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={STAGE.fg} />
        </View>
      ) : null}

      {errored && !still && !removed ? (
        <View style={styles.clipError} pointerEvents="box-none">
          <Text variant="footnote" color={STAGE.fg}>{giveUp ? S.skipping : S.couldntPlay}</Text>
          {giveUp ? null : (
            <Touchable onPress={retryClip} feedback="scale" style={styles.retryButton} accessibilityLabel={S.retry}>
              <Icon name="refresh" size={13} color={STAGE.fg} />
              <Text variant="caption" weight="600" color={STAGE.fg}>{S.retry}</Text>
            </Touchable>
          )}
        </View>
      ) : null}

      <Animated.View
        style={[StyleSheet.absoluteFill, chromeStyle, cleanDisplay ? styles.cleared : null]}
        pointerEvents={cleanDisplay ? 'none' : 'box-none'}
      >
        {/* The open caption reads over a deeper shade that rises from the bottom (2026-12-25, in place of the panel). */}
        {captionOpen ? (
          <Animated.View
            entering={t.prefs.reducedMotion ? undefined : FadeIn.duration(180)}
            exiting={t.prefs.reducedMotion ? undefined : FadeOut.duration(160)}
            style={[styles.captionShade, { width, height: Math.round(height * 0.72) }]}
            pointerEvents="none"
          >
            <LinearGradient colors={CAPTION_SHADE} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
          </Animated.View>
        ) : null}
        {/* Open, the caption's last row ends in "less" at the far end — exactly where the clock chip ("0:07 / 0:15")
            stands, so the block rises above the clock row. */}
        <View style={[styles.meta, { bottom: captionOpen ? metaBottom + CLOCK_ROW_H : metaBottom }]} pointerEvents="box-none">
          {post.source === 'EXPLORE' ? (
            <View style={styles.suggested} pointerEvents="none">
              <Icon name="sparkle" size={11} color={STAGE.fgMuted} />
              <Text variant="caption" color={STAGE.fgMuted} style={TEXT_SHADOW}>{S.suggestedForYou}</Text>
            </View>
          ) : null}

          {friendLine && friendActors.length ? (
            <View style={styles.friendStrip} pointerEvents="none" accessible accessibilityLabel={friendLine}>
              <AvatarStack users={friendActors} size={24} max={2} />
              <Text variant="caption" weight="600" color={STAGE.fg} numberOfLines={1} style={[TEXT_SHADOW, styles.friendText]}>
                {friendLine}
              </Text>
            </View>
          ) : null}

          {held ? <ModerationBadge item={post} compact /> : null}

          {v.repostedBy?.handle ? (
            <View style={styles.repostLine} pointerEvents="none">
              <Icon name="repost" size={11} color={STAGE.fgMuted} />
              <Text variant="caption" color={STAGE.fgMuted} numberOfLines={1} style={[TEXT_SHADOW, styles.friendText]}>
                {fillText(S.repostedBy, { handle: handleRun(v.repostedBy.handle) })}
              </Text>
            </View>
          ) : null}

          <ReelIdentity
            authorId={post._author.id}
            handle={handle}
            fullName={displayNameOf(v.displayName || post._author.full) || post._author.full}
            avatarUrl={post._author.profileImage}
            verified={v.verified ?? post._author.verified}
            hasActiveStory={v.hasActiveStory}
            publishedAt={v.repostedBy ? (v.publishedAt ?? post.createdAt) : (v.publishedAt ?? post.createdAt)}
            statusLabel={ownerLabel}
            isMine={isMine}
            signedIn={signedIn}
            isFollowing={isFollowing}
            followState={followState ?? v.followState}
            stageWidth={width}
            onAuthor={openAuthor}
            onFollow={followAuthor}
            onCancelRequest={onCancelRequest ? cancelRequest : undefined}
          />

          {isMine && (ownerState === 'REJECTED' || ownerState === null || ownerState === 'PUBLISHED') ? (
            <View style={styles.ownerRow} pointerEvents="box-none">
              {ownerState === 'REJECTED' && v.ownerStatus?.canAppeal && onAppeal ? (
                <Touchable onPress={() => onAppeal(post.id)} feedback="scale" style={styles.ownerChip} accessibilityRole="button" accessibilityLabel={S.appeal}>
                  <Icon name="flag" size={12} color={STAGE.fg} />
                  <Text variant="caption" weight="700" color={STAGE.fg}>{S.appeal}</Text>
                </Touchable>
              ) : null}
              {ownerState !== 'REJECTED' && onInsights && !held && !removed ? (
                <Touchable onPress={() => onInsights(post.id)} feedback="scale" style={styles.ownerChip} accessibilityRole="button" accessibilityLabel={S.insights}>
                  <Icon name="stats" size={12} color={STAGE.fg} />
                  <Text variant="caption" weight="700" color={STAGE.fg}>{S.insights}</Text>
                </Touchable>
              ) : null}
            </View>
          ) : null}

          {featured && !captionOpen ? (
            <Touchable onPress={openComments} feedback="dim" noAutoHitSlop style={styles.featured} accessibilityRole="button" accessibilityLabel={`${handleRun(featured.handle)}: ${featured.text}`}>
              <Text variant="footnote" color={STAGE.fg} numberOfLines={1} style={TEXT_SHADOW}>
                <Text variant="footnote" weight="700" color={STAGE.fg}>{handleRun(featured.handle) + ' '}</Text>
                {truncateGraphemes(featured.text, 120)}
              </Text>
            </Touchable>
          ) : null}

          {v.remixOf?.authorHandle && !captionOpen ? (
            /* v2: "Remix with @a" — a link to the original while it is still visible. */
            <Touchable
              onPress={v.remixOf.available && v.remixOf.authorHandle ? () => onMention(v.remixOf!.authorHandle) : undefined}
              disabled={!v.remixOf.available}
              feedback="dim"
              noAutoHitSlop
              style={styles.repostLine}
              accessibilityRole={v.remixOf.available ? 'link' : 'text'}
              accessibilityLabel={fillText(S.remixWith, { handle: handleRun(v.remixOf.authorHandle) })}
            >
              <Icon name="video" size={11} color={STAGE.fgMuted} />
              <Text variant="caption" color={STAGE.fgMuted} numberOfLines={1} style={[TEXT_SHADOW, styles.friendText]}>
                {fillText(S.remixWith, { handle: handleRun(v.remixOf.authorHandle) })}
              </Text>
            </Touchable>
          ) : null}

          <LimitedText limited={(post as any).limited} mine={isMine} note={(post as any).limitedNote} compact>
            <ReelCaption
              key={`${post.id}:${translation?.showing ? 't' : 'o'}`}
              postId={post.id}
              body={translation?.showing ? translation.text : post.body}
              open={captionOpen}
              maxHeight={Math.round(height * 0.42)}
              translation={translation}
              canTranslate={signedIn && !!post.body}
              publishedAt={v.publishedAt ?? post.createdAt ?? null}
              onOpen={() => setExpanded(true)}
              onClose={() => setExpanded(false)}
              onTag={onTag}
              onMention={onMention}
            />
          </LimitedText>
          {translation && !captionOpen ? (
            <Touchable
              onPress={() => toggleCaptionTranslation(post.id)}
              feedback="dim"
              noAutoHitSlop
              style={styles.repostLine}
              accessibilityRole="button"
              accessibilityLabel={translation.showing ? S.showOriginal : S.translate}
            >
              <Icon name="language" size={11} color={STAGE.fgMuted} />
              <Text variant="caption" color={STAGE.fgMuted} numberOfLines={1} style={[TEXT_SHADOW, styles.friendText]}>
                {translation.showing ? `${S.translated} · ${S.showOriginal}` : S.translate}
              </Text>
            </Touchable>
          ) : null}

          {captionOpen ? null : <SoundTicker
            name={noSound ? S.noSound : (post.soundName || v.sound?.title
              || (v.sound?.authorHandle ? `Original sound · ${handleRun(v.sound.authorHandle)}` : ''))}
            coverUrl={noSound ? null : soundCover}
            linked={!noSound && !!post.soundUrl}
            playing={playing && !noSound}
            failed={!noSound && soundFailed}
            onPress={!noSound && post.soundUrl ? openSound : undefined}
            onLongPress={!noSound && post.soundUrl ? copySound : undefined}
          />}
        </View>

        {/* The wrapper owns the placement and the rail is an ordinary column
            inside it — see ReelActionRail's header for why the rail may not
            position itself. */}
        <View style={[styles.railWrap, { bottom: railBottom }]} pointerEvents="box-none">
          <ReelActionRail
            likes={post.likes}
            comments={post.comments}
            shares={post.shares}
            saves={post.saves}
            liked={post.liked}
            reaction={post.myReaction}
            saved={post.saved}
            hideLikeCount={likeCountHiddenOf(post, isMine)}
            commentsOff={commentsOffOf(post)}
            disabled={held || removed || (isMine && ownerState != null && ownerState !== 'PUBLISHED')}
            onLike={likePost}
            onFire={firePost}
            onSave={savePost}
            onSaveLongPress={onSaveLongPress ? () => onSaveLongPress(post.id) : undefined}
            onShare={sharePost}
            onComment={openComments}
            onCommentsOff={onCommentsOff}
            onMore={onMore}
          />
        </View>

        {/* Inside the chrome layer, so a hold clears the frame COMPLETELY —
            a scrub line left burning over a hidden caption contradicts the
            whole gesture. Opacity never blocks touches, so the scrub target
            survives the fade and puts the chrome straight back up. */}
        {active && !removed ? (
          <ReelProgressBar
            transport={transport}
            width={width}
            bottom={bottomInset}
            /* Chrome stays up through a scrub: the whole point of dragging is
               to watch the frame change against the caption you were reading.
               The ref is the auto-advance veto — see the onEnded effect. */
            onScrubStart={() => { scrubbingRef.current = true; showChrome(true); reelTelemetry.ui(post.id, 'scrub') }}
            onScrubEnd={() => { scrubbingRef.current = false; showChrome(true) }}
          />
        ) : null}
      </Animated.View>

    </View>
  )
})

/* ---------------------------------------------------------
   The neutral plate.

   Anything further than the pager's live window renders THIS
   instead of a ReelCard: no player, no audio objects, no
   overlay fetch. It carries just enough — the poster if we
   have one, the handle, the first line of the caption — that a
   fast flick reads as content going past rather than as the
   list breaking.

   The window is deliberately wider than the recycler's engaged
   set (ReelPager's LIVE), so a normal swipe never crosses this
   boundary — a mounted cell that changed its item type would
   be a full card built inside the gesture. What lands here is
   a JUMP: a scrollToIndex correction, or a deep link opening
   mid-list.
   --------------------------------------------------------- */

export const ReelStaticPage = React.memo(function ReelStaticPage({ post, width, height, bottomInset }: {
  post: ViewPost
  width: number
  height: number
  bottomInset: number
}) {
  const poster = post.media?.[0]?.poster
  const showPoster = !!poster && poster !== clipUrlOf(post)
  return (
    <View style={{ width, height, backgroundColor: STAGE.black }}>
      <LinearGradient
        colors={PLATE_GRADIENT}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {showPoster || isStillReel(post) ? (
        /* Dead media falls to the gradient plate underneath. */
        <RemoteImage
          source={isStillReel(post) ? post.media[0].url : poster!}
          fallback="hidden"
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          cachePolicy="memory-disk"
          recyclingKey={post.id}
        />
      ) : null}
      <LinearGradient
        colors={[STAGE.transparent, STAGE.scrimBottom]}
        style={[styles.scrimBottom, { width }]}
        pointerEvents="none"
      />
      <View style={[styles.meta, { bottom: bottomInset + 22 }]} pointerEvents="none">
        <View style={styles.identity}>
          <Avatar uri={post._author.profileImage} name={post._author.full} seed={post._author.id} size={30} />
          <Text variant="subhead" weight="600" color={STAGE.fg} style={TEXT_SHADOW}>@{post._author.handle}</Text>
        </View>
        {post.body ? (
          <Text variant="callout" color={STAGE.fgMuted} numberOfLines={1} style={TEXT_SHADOW}>{post.body}</Text>
        ) : null}
      </View>
    </View>
  )
})

/* ---------------------------------------------------------
   The caption.

   RichText is the app's renderer, but it paints with theme
   text colours — which are near-black in light mode and would
   vanish over a video. A reel caption is PLAIN text by
   contract, so it gets a small tokeniser instead of a themed
   block renderer.
   --------------------------------------------------------- */

/* The caption, IN PLACE over the video (2026-12-25 — it replaced the glass panel at the owner's request):

     closed   one line with the ellipsis and a bold "more" at its end (only when the text does not fit);
              tapping the line or "more" opens it.
     open     the whole caption where it was, over a deeper shade: one paragraph per line, each in its own direction;
              #tags / @mentions / links tappable in a soft sky blue; a line of only tags as one tinted line; a credit
              line ("Video: … · CC BY-SA 4.0") smaller and quieter; Translate; then the date with a bold "less" at the
              end. A long caption scrolls inside its own box (`maxHeight`), the rail stays where it is, and a tap on
              the text, on "less", on the video or Back folds it again.

   Never yellow; the tint is the same sky the old panel used. */
const CAPTION_LINK = '#8FCBFF'
const CAPTION_SHADE = ['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.86)'] as const

function ReelCaption({
  postId, body, open, maxHeight, translation, canTranslate, publishedAt, onOpen, onClose, onTag, onMention,
}: {
  postId: string
  body: string
  open: boolean
  maxHeight: number
  translation: ReturnType<typeof useCaptionTranslation>
  canTranslate: boolean
  publishedAt: string | number | null
  onOpen: () => void
  onClose: () => void
  onTag: (tag: string) => void
  onMention: (handle: string) => void
}) {
  const t = useTheme()
  const lang = viewerLang(t.language)
  const S = reelText(lang)
  const preview = React.useMemo(() => captionPreview(body), [body])
  /* Two invisible twins measured by HEIGHT (onLayout works everywhere; onTextLayout does not exist on the web build):
     the whole text at the caption's width, and one line of it. Lines = their ratio, so text size and script never
     throw the count off. */
  const [measured, setMeasured] = React.useState<{ text: string; full: number | null; one: number | null }>({ text: preview, full: null, one: null })
  if (measured.text !== preview) setMeasured({ text: preview, full: null, one: null })
  const fresh = measured.text === preview
  const lines = fresh && measured.full && measured.one ? Math.round(measured.full / measured.one) : null
  const more = lines != null && captionNeedsMore(lines, preview, 1)
  const [translating, setTranslating] = React.useState(false)

  /* Back folds an open caption before it leaves the screen. */
  React.useEffect(() => {
    if (!open) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => sub.remove()
  }, [open, onClose])

  if (!body) return null

  if (isRedactedText(body)) {
    return (
      <View style={styles.redacted}>
        <Icon name="warning" size={12} color={STAGE.warn} />
        <Text variant="footnote" color={STAGE.warn}>{S.captionRemoved}</Text>
      </View>
    )
  }

  const openLink = (raw: string) => {
    const url = safeLinkUrl(raw)
    if (!url) return
    Linking.openURL(url).catch(() => toast.error(url))
  }
  /* drawnRun: a tag / mention keeps its shape inside a paragraph of the other direction (`#usul`, never `usul#`). */
  const runsOf = (text: string, variant: 'callout' | 'footnote', tint: string, baseColor: string) =>
    splitCaption(text).map((seg, i) => {
      const run = drawnRun(seg)
      if (seg.kind === 'tag') return <Text key={i} variant={variant} weight="700" color={tint} onPress={() => onTag(seg.value)}>{run}</Text>
      if (seg.kind === 'mention') return <Text key={i} variant={variant} weight="700" color={tint} onPress={() => onMention(seg.value)}>{run}</Text>
      if (seg.kind === 'link') return <Text key={i} variant={variant} weight="500" color={tint} underline onPress={() => openLink(seg.value)}>{run}</Text>
      return <Text key={i} variant={variant} color={baseColor}>{run}</Text>
    })

  if (!open) {
    /* box-none: the closed caption must not turn its whole column into a tap sink. */
    return (
      <View style={styles.captionRow} pointerEvents="box-none">
        <Text
          variant="callout"
          color={STAGE.fg}
          numberOfLines={1}
          align="auto"
          onPress={more ? onOpen : undefined}
          suppressHighlighting
          style={[styles.captionLine, TEXT_SHADOW]}
        >
          {runsOf(preview, 'callout', STAGE.fg, STAGE.fg)}
        </Text>
        {more ? (
          <Text
            variant="callout"
            weight="700"
            color={STAGE.fg}
            onPress={onOpen}
            suppressHighlighting
            accessibilityRole="button"
            accessibilityLabel={S.expandCaption}
            style={[styles.captionMore, TEXT_SHADOW]}
          >
            {S.captionMore}
          </Text>
        ) : null}
        {/* The twins: invisible, never read aloud — they only measure. */}
        {lines === null ? (
          <View style={styles.captionTwin} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text
              variant="callout"
              align="auto"
              style={styles.captionTwinText}
              onLayout={e => { const h = e.nativeEvent.layout.height; setMeasured(m => (m.text === preview ? { ...m, full: h } : m)) }}
            >
              {preview}
            </Text>
            <Text
              variant="callout"
              numberOfLines={1}
              style={styles.captionTwinText}
              onLayout={e => { const h = e.nativeEvent.layout.height; setMeasured(m => (m.text === preview ? { ...m, one: h } : m)) }}
            >
              {preview.slice(0, 1) || ' '}
            </Text>
          </View>
        ) : null}
      </View>
    )
  }

  const paragraphs = paragraphsOf(body)
  const bodyDir = captionDir(body, t.dir)
  const date = publishedAt != null ? captionDateTime(publishedAt, lang) : ''
  const translate = async () => {
    setTranslating(true)
    try { await translateCaption(postId, lang, S) } finally { setTranslating(false) }
  }
  const translateLabel = translation
    ? (translation.showing ? `${S.translated} · ${S.showOriginal}` : S.translateShort)
    : canTranslate ? (translating ? S.translatingNow : S.translateShort) : null

  return (
    <View style={styles.captionOpen}>
      <ScrollView
        style={{ maxHeight }}
        showsVerticalScrollIndicator={false}
        bounces={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
        {paragraphs.map((p, i) => {
          if (p === '') return <View key={i} style={styles.captionGap} />
          /* A paragraph of tappable pieces is not plain text, so its direction is worked out here (first strong letter). */
          const dir = paragraphDir(p, bodyDir)
          const credit = isCreditLine(p)
          const tags = !credit && isTagLine(p)
          return (
            <Text
              key={i}
              variant={credit ? 'footnote' : 'callout'}
              color={credit ? STAGE.fgMuted : STAGE.fg}
              align={dir === 'rtl' ? 'right' : 'left'} // l10n-ok: the paragraph's own direction, worked out from its letters
              onPress={onClose}
              suppressHighlighting
              style={[
                credit ? styles.captionCredit : styles.captionPara,
                (credit || tags) && i > 0 ? styles.captionSpaced : null,
                { writingDirection: dir },
                TEXT_SHADOW,
              ]}
            >
              {runsOf(p, credit ? 'footnote' : 'callout', CAPTION_LINK, credit ? STAGE.fgMuted : STAGE.fg)}
            </Text>
          )
        })}
      </ScrollView>

      {translateLabel ? (
        <Touchable
          onPress={() => { if (translation) toggleCaptionTranslation(postId); else void translate() }}
          disabled={translating}
          feedback="dim"
          noAutoHitSlop
          accessibilityRole="button"
          accessibilityLabel={translation?.showing ? S.showOriginal : S.translate}
          accessibilityState={{ busy: translating }}
          style={styles.captionTranslate}
        >
          <Icon name="language" size={13} color={CAPTION_LINK} />
          <Text variant="footnote" weight="600" color={CAPTION_LINK} numberOfLines={1} style={TEXT_SHADOW}>{translateLabel}</Text>
        </Touchable>
      ) : null}

      <View style={styles.captionFoot}>
        <Text variant="footnote" color={STAGE.fgMuted} numberOfLines={1} align="ui" style={[styles.flexShrink, TEXT_SHADOW]}>{date}</Text>
        <Touchable
          onPress={onClose}
          feedback="dim"
          noAutoHitSlop
          accessibilityRole="button"
          accessibilityLabel={S.collapseCaption}
          style={styles.captionLessHit}
        >
          <Text variant="callout" weight="700" color={STAGE.fg} style={TEXT_SHADOW}>{S.captionLess}</Text>
        </Touchable>
      </View>
    </View>
  )
}

/* expo-video players are imperative native objects: rate and subtitle track
   are selected by ASSIGNMENT. Kept at module scope so the card's effects call
   a function instead of mutating a prop in place. Both swallow a released
   player — the next active page sets its own. */
function setPlaybackRate(player: VideoPlayer, rate: number) {
  try { player.playbackRate = rate } catch { /* released */ }
}

function selectSubtitles(player: VideoPlayer, on: boolean, lang: string) {
  try {
    const tracks = player.availableSubtitleTracks || []
    player.subtitleTrack = on
      ? (tracks.find(x => String(x.language || '').toLowerCase().startsWith(lang)) || tracks[0] || null)
      : null
  } catch { /* released */ }
}

/* A reel's media ratio is declared on the row ('9/16'); the overlay rect is
   derived from it until a still's real intrinsics land. */
/* The intrinsic aspect the OVERLAY is placed against — not a display hint.
   `media[*].ratio` is a CARD hint the adapters hard-code ('16/10' from the full
   read, '9/16' from a feed row): it says how a tile should be shaped, never how
   tall the clip is. Feeding the 16/10 one to mediaRect() made the reel's rect
   1482pt wide inside a 428pt card, and since an item's size is `s × rect.width`
   every word came out three and a half times too big the moment the pager
   hydrated the full post. A clip's real intrinsics are not on the wire, so the
   honest answer is the format the composer authored against — 9:16 — and a
   STILL reel replaces it with the photo's true size at onLoad. */
function ratioOf(post: ViewPost): { w: number; h: number } {
  if (!isStillReel(post)) return RATIO_FALLBACK
  const raw = post.media?.[0]?.ratio
  const m = typeof raw === 'string' ? /^(\d+)\s*\/\s*(\d+)$/.exec(raw) : null
  if (!m) return RATIO_FALLBACK
  const w = Number(m[1]); const h = Number(m[2])
  return w > 0 && h > 0 ? { w, h } : RATIO_FALLBACK
}

const styles = StyleSheet.create({
  scrimTop: { position: 'absolute', top: 0, left: 0, height: 150 },
  scrimBottom: { position: 'absolute', bottom: 0, left: 0, height: 280 },
  playGlyph: {
    position: 'absolute',
    alignSelf: 'center',
    top: '46%',
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(0,0,0,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* Anchored at the origin; the tap point rides in on translate so a burst
     never triggers a layout pass. */
  burst: { position: 'absolute', left: 0, top: 0, width: 88, height: 88, alignItems: 'center', justifyContent: 'center' },
  meta: { position: 'absolute', start: 14, end: 78, gap: space.sm2 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start' },
  /* A chip, not a pill: the only pills in the app are unread counters and the
     LIVE badge (DESIGN.md §8.9). */
  followChip: {
    height: 26,
    paddingHorizontal: space.sm2,
    ...setback(shape.chip),
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.7)',
    /* A bare hairline over a bright frame is a white outline on white. The
       glass plate is what makes it a control rather than a suggestion. */
    backgroundColor: STAGE.glass,
    alignItems: 'center',
    justifyContent: 'center',
    marginStart: space.xxs,
  },
  /* the inline caption (2026-12-25) */
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '100%' },
  captionLine: { flexShrink: 1, lineHeight: 22 },
  captionMore: { lineHeight: 22 },
  captionTwin: { position: 'absolute', start: 0, end: 0, top: 0, opacity: 0 },
  captionTwinText: { lineHeight: 22 },
  captionOpen: { gap: space.sm },
  captionPara: { lineHeight: 24 },
  captionCredit: { lineHeight: 19 },
  captionSpaced: { marginTop: space.sm2 },
  captionGap: { height: space.sm },
  captionTranslate: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.xs2, minHeight: 28 },
  captionFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  captionLessHit: { minHeight: 32, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  captionShade: { position: 'absolute', start: 0, bottom: 0 },
  flexShrink: { flexShrink: 1 },
  /* Same width as the visible caption, zero opacity: it only reports its line count. */
  redacted: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  suggested: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, alignSelf: 'flex-start' },
  friendStrip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', maxWidth: '100%' },
  friendText: { flexShrink: 1 },
  /* The rail's anchor: `end` + `alignItems`, and NO `start` — a full-width box
     would blanket the frame and eat every tap meant for the video. Height comes
     from the in-flow column inside it. */
  railWrap: { position: 'absolute', end: 8, alignItems: 'center' },
  clipError: {
    position: 'absolute',
    alignSelf: 'center',
    top: '42%',
    alignItems: 'center',
    gap: space.sm2,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    /* A popover-sized plate over the frame: setback, never a uniform radius. */
    ...setback(shape.popover),
    borderCurve: 'continuous',
    backgroundColor: STAGE.glassStrong,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs2,
    height: 30,
    paddingHorizontal: space.md,
    ...setback(shape.buttonSm),
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  removed: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center', padding: 34 },
  cleared: { opacity: 0 },
  spinner: { position: 'absolute', alignSelf: 'center', top: '46%', padding: space.md, borderRadius: 24, backgroundColor: STAGE.glass },
  repostLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, alignSelf: 'flex-start', maxWidth: '100%' },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start' },
  ownerChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30, paddingHorizontal: space.sm2,
    ...setback(shape.chip), borderCurve: 'continuous', backgroundColor: STAGE.glass,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)',
  },
  featured: { alignSelf: 'flex-start', maxWidth: '100%', paddingVertical: 2 },
  removedNote: { maxWidth: 300, marginTop: space.xs2 },
})
