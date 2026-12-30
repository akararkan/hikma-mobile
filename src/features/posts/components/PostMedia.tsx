/* =========================================================
   PostMedia — one renderer for the three things a post's media
   slot can be.

   IMAGE   expo-image, sized from the picture's own proportions
           so a portrait photo is not letterboxed into a strip.
   VIDEO   expo-video behind the poster, muted + looping. The
           PLAYER only exists while the card is the most-visible
           row (`autoplay`): every mounted player holds a
           hardware decoder, the list's draw window keeps
           several video cards mounted at once, and a phone caps
           decoders at a handful — past the cap playback fails
           silently on the oldest. Same rule the reels pool
           enforces (useReelPlayerPool). Everything else shows
           its poster.
   VOICE   expo-audio behind a compact transport. VOICE_POST
           puts the playable audio in `audioUrl`, not `media`.

   The player hooks live in the leaf components, so a text-only
   card never constructs one.
   ========================================================= */
import { api } from '@/shared/api'
import { ratioOf, type FeedMedia } from '@/features/feeds/components/types'
import { pickImageUrl, placeholderOf, ratioFromSize } from '@/features/media/services/imageVariants'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { WithheldMedia } from '@/features/media/components/WithheldMedia'
import { MediaLayoutView } from '@/features/media/components/MediaLayoutView'
import { VoiceTransport } from '@/features/media/components/VoiceTransport'
import { mayAutoPlayVideos } from '@/features/media/services/mediaPrefs'
import { bestPlayableUrl } from '@/features/media/services/videoSource'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { useCarouselMirrored } from '@/shared/hooks/useCarouselMirrored'
import { MediaCountChip, MediaDots, MediaNavButtons } from '@/shared/ui/MediaDots'
import { openMediaViewer, useMediaViewerOpen } from '@/features/media/viewer/mediaViewerBus'
import { viewerSlice } from '@/features/media/lib/viewerItems'
import { useMediaViewerText } from '@/shared/lib/useMediaViewerText'
import { offsetForPage, pageFromOffset } from '@/shared/lib/carouselRtl'
import { space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable, toast } from '@/shared/ui'
import { useAudioPlayer, useAudioPlayerStatus } from '@/shared/device/audio'
import { useIsFocused } from 'expo-router'
import { openResource } from '@/features/media/document/documentViewerBus'
import { VideoView, useVideoPlayer } from 'expo-video'
import React from 'react'
import { ScrollView, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'

/* The band a feed picture is allowed to occupy. Outside it a photo is
   cropped rather than allowed to push the next card off the screen. */
const MIN_RATIO = 4 / 5
const MAX_RATIO = 16 / 9

/* FeedCard media recipe (DESIGN.md §6): in-card media is the sanctioned
   uniform-radius exception — 8 on all four corners, no setback. It
   letterboxes on true black, never a clay ground — clay casts photos. */
const MEDIA_RADIUS = 8
const LETTERBOX = '#000'

export interface PostMediaProps {
  media?: FeedMedia[] | null
  /** TEXT | EMBEDDED | REEL | VOICE_POST — drives the reel chrome. */
  postType?: string
  /** VOICE_POST's playable audio; the adapter puts it outside `media`. */
  audioUrl?: string | null
  /** The owning post — lets a voice row whose feed shape carried no audio
   *  resolve it from GET /posts/{id} on the first tap. */
  postId?: string
  /** A reel's sticker layer, drawn over the video at full size. */
  overlayUrl?: string | null
  /** Attached Sound (§19) — a marquee-ish label under the media. */
  soundName?: string
  /** True only for the single most-visible card in the list. */
  autoplay?: boolean
  muted?: boolean
  onToggleMute?: () => void
  onPress?: () => void
  onLongPress?: () => void
  /** Cap the media height as a fraction of the window. */
  maxHeightRatio?: number
  radius?: number
  style?: StyleProp<ViewStyle>
  /** A withheld (not yet approved) file became public — re-read the post. */
  onMediaCleared?: () => void
  /** The server's `layout` block (create-flow Part D). Present → the shared MediaLayoutView draws the media (true shape,
   *  author's layout, full-screen viewer); absent → the legacy renderer below, untouched. */
  layout?: { mode?: string | null; frameMode?: string | null; frameRatio?: number | null; arrangement?: string | null } | null
  /** 'viewer' (default) opens THE full-screen viewer at the tapped item; 'press' hands every tap to `onPress`. */
  mediaTap?: 'viewer' | 'press'
  /** The card decides when to open (double tap = like): called on every media tap with the opener for the tapped
   *  item, or null when it may not open (a reel, a pending item) — the card then does its own `onPress`. */
  onMediaTap?: (open: (() => void) | null) => void
}

export function PostMedia({
  media, postType, audioUrl, postId, overlayUrl, soundName,
  autoplay = false, muted = true, onToggleMute, onPress, onLongPress,
  maxHeightRatio = 0.6, radius, style, onMediaCleared, layout, mediaTap = 'viewer', onMediaTap,
}: PostMediaProps) {
  /* Hooks before the early returns. The tapped media's box: the viewer grows out of it, and focus returns to it. */
  const mediaRef = React.useRef<View>(null)
  const viewerOpen = useMediaViewerOpen()
  if (postType === 'VOICE_POST') {
    /* With or without a url: a feed row can arrive with the audio missing
       (the hydrator omits it), and the transport then resolves the detail on
       the first tap — the web player's resolveSrc, ported. A dead card that
       renders only the caption is the failure this branch exists to prevent. */
    return <VoicePlayer url={audioUrl ?? null} postId={postId} style={style} />
  }
  /* Generic file attachments (the backend types them OTHER — POST_MEDIA
     accepts any non-executable file now) render as tappable rows under the
     visual media, never as broken picture tiles. */
  const docs = (media || []).filter(m => m.type === 'OTHER' && m.url)
  const visuals = (media || []).filter(m => m.type !== 'OTHER')
  const url = visuals[0]?.url
  const r = radius ?? MEDIA_RADIUS
  const isReel = postType === 'REEL'

  /* Media viewer brief §4: a tap opens THE viewer at the tapped item (reels keep their own viewer). An item that may not
     open (pending, withheld, no address) falls back to the old tap. */
  /* `canOpenAt` is pure (labels read it while rendering); the ref is only read when a tap actually opens. */
  const canOpenAt = (i: number): boolean => !isReel && mediaTap === 'viewer' && viewerSlice(visuals, i) != null
  const tapAt = (i: number) => {
    const open = canOpenAt(i) ? () => { openMediaViewer(visuals, i, { from: mediaRef.current }) } : null
    if (onMediaTap) { onMediaTap(open); return }
    if (open) open()
    else onPress?.()
  }
  const tappable = !!onPress || !!onMediaTap || mediaTap === 'viewer'

  /* Quarantine: the lead item is not approved yet. A quiet tile, never a URL — and for a multi-item album, the
     withheld pages become tiles inside the carousel below (FeedMediaCarousel). */
  if (visuals[0]?.withheld && visuals.length === 1) {
    return (
      <View style={style}>
        <WithheldMedia assetId={visuals[0].assetId} ratio={ratioFromSize(visuals[0].width, visuals[0].height)} radius={r} onCleared={onMediaCleared} />
        {docs.map((d, i) => <PostFileRow key={i} url={d.url!} />)}
      </View>
    )
  }
  if (!url && !docs.length && !visuals.some(m => m.withheld)) return null

  if (!url && !visuals.some(m => m.withheld)) {
    return (
      <View style={style}>
        {docs.map((d, i) => <PostFileRow key={i} url={d.url!} />)}
        {soundName ? <SoundLine name={soundName} /> : null}
      </View>
    )
  }

  /* Create-flow Part D: a post that carries its layout is drawn by the ONE shared renderer — the same component and
     function the composer previews with, so followers see exactly what the author chose. Quarantined media keeps the
     legacy path below (it owns the "under review" tiles); a reel keeps its own player chrome. */
  if (!isReel && layout && visuals.length > 0 && !visuals.some(m => m.withheld)) {
    return (
      <View style={style}>
        <View ref={mediaRef} collapsable={false}>
          <MediaLayoutView
            media={visuals}
            layout={layout}
            recyclingKey={String(postId ?? url)}
            autoplay={autoplay}
            muted={muted}
            onToggleMute={onToggleMute}
            onOpen={tapAt}
            onLongPress={onLongPress}
            radius={r}
          />
        </View>
        {docs.map((d, i) => <PostFileRow key={i} url={d.url!} />)}
        {soundName ? <SoundLine name={soundName} /> : null}
      </View>
    )
  }

  /* Multi-image posts page IN the card — the full album used to be invisible
     until the detail screen (only media[0] rendered, no hint more existed). */
  if (!isReel && visuals.length > 1) {
    return (
      <View style={style}>
        <View ref={mediaRef} collapsable={false}>
          <FeedMediaCarousel
            media={visuals}
            carouselKey={String(postId ?? url)}
            maxHeightRatio={maxHeightRatio}
            onTap={tappable ? tapAt : undefined}
            opens={canOpenAt}
            onLongPress={onLongPress}
            radius={r}
          />
        </View>
        {docs.map((d, i) => <PostFileRow key={i} url={d.url!} />)}
        {soundName ? <SoundLine name={soundName} /> : null}
      </View>
    )
  }

  if (!url) return null
  const lead = visuals[0]!
  const inner =
    lead.type === 'VIDEO' ? (
      <VideoMedia
        /* HLS-first: the adaptive master from `variants` when the pipeline made
           one, else the progressive url as before. VideoMedia keys its player
           on this prop, so the recycle key follows whatever url is PLAYED. */
        url={bestPlayableUrl(lead) || url}
        poster={lead.poster ?? null}
        blurhash={lead.blurhash ?? null}
        overlayUrl={overlayUrl}
        isReel={isReel}
        /* one player alive: the card pauses while the full-screen viewer is up */
        autoplay={autoplay && !viewerOpen}
        muted={muted}
        onToggleMute={onToggleMute}
        maxHeightRatio={maxHeightRatio}
        radius={r}
      />
    ) : (
      <ImageMedia url={pickImageUrl(lead.variants, 'feed', url)} placeholder={placeholderOf(lead)} dominantColor={lead.dominantColor ?? null} ratioHint={lead.ratio} knownRatio={ratioFromSize(lead.width, lead.height)} radius={r} maxHeightRatio={maxHeightRatio} />
    )

  return (
    <View style={style}>
      {/* `alt` IS the accessibility label (feed/types.ts) — without it every
          media card in every feed is announced as an unnamed button, and the
          alt text the author typed is fetched and then thrown away. */}
      <View ref={mediaRef} collapsable={false}>
        <SingleTap lead={lead} opens={canOpenAt(0)} onPress={tappable ? () => tapAt(0) : undefined} onLongPress={onLongPress}>
          {inner}
        </SingleTap>
      </View>
      {docs.map((d, i) => <PostFileRow key={i} url={d.url!} />)}
      {soundName ? <SoundLine name={soundName} /> : null}
    </View>
  )
}

/* The lone item's tap target. Its label says what the tap does: "Open photo" when the viewer opens. */
function SingleTap({ lead, opens, onPress, onLongPress, children }: { lead: FeedMedia; opens: boolean; onPress?: () => void; onLongPress?: () => void; children: React.ReactNode }) {
  const mt = useMediaViewerText()
  const video = lead.type === 'VIDEO'
  return (
    <Touchable
      onPress={onPress}
      onLongPress={onLongPress}
      feedback="none"
      noAutoHitSlop
      disabled={!onPress && !onLongPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={lead.alt || (opens ? mt(video ? 'mediaViewer.openOneVideo' : 'mediaViewer.openOnePhoto') : video ? 'Video' : 'Photo')}
    >
      {children}
    </Touchable>
  )
}

/* A generic file attachment row: attachment glyph + decoded storage basename
   + extension chip. Tapping reads a PDF or other document in the in-app
   reader (owner, 2026-12-27); anything else opens in the in-app browser. Posts persist only
   mediaUrls, so the basename is the best display name available. */
function PostFileRow({ url }: { url: string }) {
  const t = useTheme()
  const c = t.colors
  let name = 'Attachment'
  try {
    const seg = url.split('?')[0].split('#')[0].split('/').filter(Boolean).pop() || ''
    name = decodeURIComponent(seg) || 'Attachment'
  } catch { /* keep the fallback */ }
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : 'FILE'
  return (
    <Touchable
      onPress={() => { void openResource(url, { name }).then(ok => { if (!ok) toast.warn('Could not open this file') }) }}
      feedback="dim"
      accessibilityLabel={`Open attachment ${name}`}
      style={[styles.fileRow, { borderColor: c.separator, borderRadius: t.radius.sm, backgroundColor: c.surfaceSunken }]}
    >
      <Icon name="attachment" size={18} color={c.textMuted} />
      <Text variant="footnote" caps={false} numberOfLines={1} style={styles.fileName}>{name}</Text>
      <Text variant="micro" color={c.textMuted}>{ext}</Text>
    </Touchable>
  )
}

/* ---------------------------------------------------------
   The in-card album pager. Discipline for a recycled row:
   · ONE fixed 4:5 box — mixed ratios must not change the cell
     height mid-swipe, or FlashList re-measures and the feed
     jumps under the finger;
   · ±1 decode window — an eight-photo album must not pay
     eight decodes for one visible page;
   · page state is keyed to the POST, so a recycled cell never
     opens on the previous album's page (and the pager is
     scrolled home imperatively — no wrong first frame).
   Videos page as posters; the detail carousel owns playback.
   --------------------------------------------------------- */
function FeedMediaCarousel({
  media, carouselKey, maxHeightRatio, onTap, opens, onLongPress, radius,
}: {
  media: any[]
  carouselKey: string
  maxHeightRatio: number
  /** Tap on page `i`: the card opens the viewer there (or its own tap when the item may not open). */
  onTap?: (i: number) => void
  opens: (i: number) => boolean
  onLongPress?: () => void
  radius: number
}) {
  const t = useTheme()
  const c = t.colors
  const mt = useMediaViewerText()
  const winH = useWindowDimensions().height
  const scroller = React.useRef<ScrollView>(null)
  const mirrored = useCarouselMirrored()
  const [w, setW] = React.useState(0)

  const [pageState, setPageState] = React.useState({ key: carouselKey, page: 0 })
  if (pageState.key !== carouselKey) setPageState({ key: carouselKey, page: 0 })
  const page = pageState.page

  React.useEffect(() => {
    /* The derived reset above changed the STATE; the native scroller still
       sits wherever the previous album left it. */
    scroller.current?.scrollTo({ x: offsetForPage(0, w, media.length, mirrored), animated: false })
  }, [carouselKey, w, media.length, mirrored])

  /* One frame for the whole album, shaped by its TALLEST picture (clamped to the feed band), so every picture sits whole
     inside it — a wide photo is not given a tall black box, a portrait is not cut. */
  const frameRatio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, Math.min(...media.map((m: any) => ratioFromSize(m.width, m.height) ?? 4 / 5))))
  const h = w ? Math.min(Math.round(w / frameRatio), Math.round(winH * maxHeightRatio)) : 0

  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <View style={{ height: h }}>
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          /* The active dot follows the finger: the page under the middle, on every scroll frame. */
          scrollEventThrottle={32}
          onScroll={e => {
            const next = pageFromOffset(e.nativeEvent.contentOffset.x, Math.max(1, w), media.length, mirrored)
            setPageState(s => (s.page === next ? s : { ...s, page: next }))
          }}
        >
          {media.map((m: any, i: number) => (
            <Touchable
              key={`${m.url}:${i}`}
              onPress={onTap ? () => onTap(i) : undefined}
              onLongPress={onLongPress}
              feedback="none"
              noAutoHitSlop
              disabled={!onTap && !onLongPress}
              accessibilityRole="imagebutton"
              accessibilityLabel={m.alt || (opens(i)
                ? mt(m.type === 'VIDEO' ? 'mediaViewer.openVideo' : 'mediaViewer.openPhoto', { current: i + 1, total: media.length })
                : `${m.type === 'VIDEO' ? 'Video' : 'Photo'} ${i + 1} of ${media.length}`)}
              style={{ width: w, height: h, backgroundColor: LETTERBOX, borderRadius: radius, overflow: 'hidden' }}
            >
              {Math.abs(i - page) <= 1 ? (
                /* Moderation can delete an asset after publish — the overlay
                   glyph on the letterbox ground beats a blurhash that never
                   resolves (image-moderation-frontend.md). */
                m.withheld ? (
                  <WithheldMedia assetId={m.assetId} radius={radius} onCleared={undefined} style={StyleSheet.absoluteFill} />
                ) : <RemoteImage
                  source={m.type === 'VIDEO' ? (m.poster || m.url) : pickImageUrl(m.variants, 'large', m.url)}
                  fallback="overlay"
                  placeholder={placeholderOf(m)}
                  style={StyleSheet.absoluteFill}
                  contentFit="contain"
                  transition={150}
                  cachePolicy="memory-disk"
                  recyclingKey={`${carouselKey}:${i}`}
                />
              ) : null}
              {m.type === 'VIDEO' ? (
                <View style={styles.carouselPlayWrap} pointerEvents="none">
                  <View style={[styles.carouselPlay, { backgroundColor: c.overlayChip }]}>
                    <Icon name="play" size={20} color={c.overlayText} filled />
                  </View>
                </View>
              ) : null}
            </Touchable>
          ))}
        </ScrollView>
        {/* THE dots (shared/ui MediaDots): inside the media, from the COUNT, following the finger. */}
        <MediaDots count={media.length} active={page} />
        <MediaCountChip count={media.length} active={page} />
        <MediaNavButtons count={media.length} active={page} onGo={i => {
          setPageState(s => ({ ...s, page: i }))
          scroller.current?.scrollTo({ x: offsetForPage(i, w, media.length, mirrored), animated: true })
        }} />
        </View>
      ) : null}
    </View>
  )
}

/* The attributed sound under a post that carries one. A caption line, not a
   control: tapping a sound belongs to the reels surface, where a sound has a
   page to open. */
function SoundLine({ name }: { name: string }) {
  const t = useTheme()
  return (
    <View style={[styles.soundRow, { paddingHorizontal: t.layout.screenPadding }]}>
      <Icon name="music" size={14} color={t.colors.textMuted} />
      <Text variant="footnote" tone="muted" numberOfLines={1} style={styles.flex}>{name}</Text>
    </View>
  )
}

/* ---------------------------------------------------------
   Image.
   --------------------------------------------------------- */

function ImageMedia({
  url, placeholder, dominantColor, ratioHint, knownRatio, radius, maxHeightRatio,
}: { url: string; placeholder?: { thumbhash: string } | { blurhash: string }; dominantColor?: string | null; ratioHint?: string; knownRatio?: number | null; radius: number; maxHeightRatio: number }) {
  const { height: winH } = useWindowDimensions()
  /* The wire hint is a web '16/10' string and is often just the adapter's
     default, so the decoded size wins the moment it arrives. The decoded
     ratio is keyed to the url it came from: FlashList recycles these
     instances, and a recycled row must fall back to its OWN hint immediately
     instead of framing the new photo in the previous item's proportions
     until onLoad lands. */
  const [decoded, setDecoded] = React.useState<{ url: string; natural: number | null }>({ url, natural: null })
  /* Render-phase reset on source change — React's derived-state idiom. */
  if (decoded.url !== url) setDecoded({ url, natural: null })
  /* Server-reported size beats the adapter's default '16/10' hint; the decoded size still wins once it lands. */
  const ratio = clamp((decoded.url === url ? decoded.natural : null) ?? knownRatio ?? ratioOf(ratioHint, 16 / 10))

  return (
    <View
      style={{
        width: '100%',
        aspectRatio: ratio,
        maxHeight: winH * maxHeightRatio,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: dominantColor || LETTERBOX,   // the pipeline's average colour paints the frame before any byte lands
      }}
    >
      <RemoteImage
        source={url}
        /* Paint-before-bytes: the pipeline's BlurHash, when the row carries
           one. Legacy media has none and keeps today's blank-then-fade.
           On a dead URL (moderation deleted the asset) RemoteImage drops the
           blurhash for the overlay glyph — otherwise the frame looks like it
           is loading forever. */
        placeholder={placeholder}
        fallback="overlay"
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={150}
        cachePolicy="memory-disk"
        recyclingKey={url}
        onLoad={e => {
          const { width, height } = e.source ?? {}
          /* Guarded by url: a late onLoad from a recycled-away source must not
             stamp its ratio onto the row's new image. */
          if (width && height) setDecoded(prev => (prev.url === url ? { url, natural: width / height } : prev))
        }}
      />
    </View>
  )
}

function clamp(r: number) {
  if (!Number.isFinite(r) || r <= 0) return 16 / 10
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, r))
}

/* ---------------------------------------------------------
   Video / reel.
   --------------------------------------------------------- */

function VideoMedia({
  url, poster, blurhash, overlayUrl, isReel, autoplay, muted, onToggleMute, maxHeightRatio, radius,
}: {
  url: string
  poster: string | null
  blurhash?: string | null
  overlayUrl?: string | null
  isReel: boolean
  autoplay: boolean
  muted: boolean
  onToggleMute?: () => void
  maxHeightRatio: number
  radius: number
}) {
  const t = useTheme()
  const c = t.colors
  const { height: winH } = useWindowDimensions()

  /* The poster stays underneath: expo-video paints nothing until the first
     frame decodes, and a black hole in a feed reads as broken. It is also the
     WHOLE frame for a non-active row — see ActiveVideo. recyclingKey, like
     ImageMedia's: without it expo-video's poster keeps painting the PREVIOUS
     row's decoded bitmap after a recycle, so video posts ghost. */
  const frame = (
    <>
      {poster ? (
        /* A dead poster degrades to the posterless case — black frame plus
           the play chrome — rather than a stuck blurhash. */
        <RemoteImage
          source={poster}
          fallback="hidden"
          placeholder={blurhash ? { blurhash } : undefined}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
          cachePolicy="memory-disk"
          recyclingKey={poster}
        />
      ) : null}

      {/* Keyed on the source: when a recycled row swaps urls, useVideoPlayer
          RELEASES the old player while the native view is still mounted, and
          re-propping that view with the released object is the
          "Cannot set prop 'player' … already released" crash. The key makes
          React replace view and player together, atomically. */}
      {/* The row's own "is this the active card" decision is necessary but not
          sufficient — a reader who set auto-download to Never, or to wi-fi
          only while on mobile data, gets the poster and a play button rather
          than a clip that started itself. Tapping still plays it. */}
      {autoplay && mayAutoPlayVideos() ? <ActiveVideo key={url} url={url} muted={muted} /> : null}

      {overlayUrl ? (
        /* Decorative layer — absence IS the quiet dead-media state. */
        <RemoteImage
          source={overlayUrl}
          fallback="hidden"
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          pointerEvents="none"
          /* The biggest bitmap in the card — a full-frame transparent PNG.
             expo-image defaults to disk-only, which re-decodes it on every
             recycle as the reader scrolls past reel posts. */
          cachePolicy="memory-disk"
          recyclingKey={overlayUrl}
        />
      ) : null}
    </>
  )

  const chrome = (
    <>
      {/* A row that is not the feed's active video is a still poster — the
          badge says "this plays" without it, a reel reads as a photo. */}
      {!autoplay ? (
        <View style={styles.playWrap} pointerEvents="none">
          <View style={[styles.playBadge, { backgroundColor: c.overlayChip }]}>
            <Icon name="play" size={22} color={c.overlayText} filled />
          </View>
        </View>
      ) : null}

      {isReel ? (
        <View style={[styles.chip, { top: 10, start: 10, backgroundColor: c.overlayChip }]}>
          <Icon name="reels" size={12} color={c.overlayText} filled />
          <Text variant="micro" color={c.overlayText}>REEL</Text>
        </View>
      ) : null}

      {onToggleMute ? (
        <Touchable
          onPress={onToggleMute}
          feedback="scale"
          accessibilityLabel={muted ? 'Unmute' : 'Mute'}
          style={[styles.speaker, { backgroundColor: c.overlayChip }]}
        >
          <Icon name={muted ? 'mute' : 'volume'} size={16} color={c.overlayText} />
        </Touchable>
      ) : null}
    </>
  )

  if (isReel) {
    /* A reel is portrait 9:16 while the card is landscape-ish, so `width:100%
       + aspectRatio + maxHeight` cannot work: when the height cap binds, Yoga
       re-derives the width from the ratio and the shrunken video parks at the
       start edge — the off-centre reel the card used to show. Instead the
       CARD gets a full-width letterbox plate (media letterboxes on #000,
       DESIGN.md §6) and the 9:16 frame centres inside it; the chrome pins to
       the plate's corners, not the video's. */
    return (
      <View
        style={{
          width: '100%',
          height: winH * maxHeightRatio,
          borderRadius: radius,
          overflow: 'hidden',
          backgroundColor: LETTERBOX,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View style={{ height: '100%', aspectRatio: 9 / 16 }}>{frame}</View>
        {chrome}
      </View>
    )
  }

  return (
    <View
      style={{
        width: '100%',
        aspectRatio: 16 / 9,
        maxHeight: winH * maxHeightRatio,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: LETTERBOX,
      }}
    >
      {frame}
      {chrome}
    </View>
  )
}

/* The decoder-holding leaf, mounted ONLY while its row is the feed's single
   active video. `autoplay` therefore gates the player's existence, not just
   play(): unmounting releases the decoder, and the poster underneath keeps
   the frame painted so the swap is invisible. Losing the paused position on
   deactivation is the accepted cost — these are muted loops. */
function ActiveVideo({ url, muted }: { url: string; muted: boolean }) {
  const player = useVideoPlayer(url, p => {
    p.loop = true
    p.muted = true
  })

  /* Two separate effects: the mute flag changes far more often than the
     mount, and re-running play() on a mute tap restarts the clip. */
  React.useEffect(() => {
    try { player.play() } catch { /* a recycled player can be released mid-effect */ }
  }, [player])

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- expo-video/expo-audio players are imperative native handles; assigning a property is their documented API
    try { player.muted = muted } catch { /* released */ }
  }, [muted, player])

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
    />
  )
}

/* ---------------------------------------------------------
   Voice post — the web's .vnp card, ported: a dark navy
   gradient plate, the cerulean play disc carrying navy ink
   (the ox.ac.uk on-dark pattern), and a Sky waveform whose
   played bars light up as the note advances.
   --------------------------------------------------------- */


/* Like ActiveVideo, the audio player's existence is gated on demand: every
   voice row the list draws would otherwise allocate a native player just by
   scrolling past. Until the first tap this is a dead transport painted at
   rest; the tap mounts ActiveVoice, which owns the hooks and starts playing.
   A row with NO url resolves one from the detail read on that first tap —
   the web player's resolveSrc, ported. */
export function VoicePlayer({ url, postId, style }: { url: string | null; postId?: string; style?: StyleProp<ViewStyle> }) {
  const focused = useIsFocused()
  const focusedRef = React.useRef(focused)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  focusedRef.current = focused
  /* Derived-state reset: a recycled cell hands this component a NEW url (or
     post) with the old state still mounted, and an activation that survived
     recycling would auto-play a row the user never tapped. Keyed on BOTH:
     two urlless voice rows differ only by postId. */
  const key = url ?? postId ?? ''
  const [state, setState] = React.useState({ key, active: false, lazy: null as string | null, busy: false })
  if (state.key !== key) setState({ key, active: false, lazy: null, busy: false })

  const playable = url || state.lazy

  /* A pushed route remains mounted under its successor, so unmount alone is
     not a navigation boundary. Retiring the active leaf on blur pauses and
     releases its native player instead of letting a voice post continue off
     screen. */
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leaving focus must stop playback state even if no render reads it in between
    if (!focused) setState(s => (s.active ? { ...s, active: false } : s))
  }, [focused])

  const onToggle = () => {
    if (!focused) return
    if (playable) { setState(s => ({ ...s, active: true })); return }
    if (!postId || state.busy) return
    setState(s => ({ ...s, busy: true }))
    api.posts.get(postId)
      .then((full: any) => {
        const resolved = full?.audioUrl || null
        setState(s => (s.key === key
          ? { ...s, lazy: resolved, active: !!resolved && focusedRef.current, busy: false }
          : s))
        if (!resolved) toast.warn('This voice post has no audio yet.')
      })
      .catch(() => {
        /* A blip stays retryable — the next tap runs the resolve again. */
        setState(s => (s.key === key ? { ...s, busy: false } : s))
      })
  }

  if (state.active && playable) return <ActiveVoice url={playable} focused={focused} style={style} />
  return (
    <VoiceTransport
      seed={playable || key || 'voice'}
      playing={false}
      position={0}
      duration={0}
      busy={state.busy}
      onToggle={onToggle}
      style={style}
    />
  )
}

function ActiveVoice({ url, focused, style }: { url: string; focused: boolean; style?: StyleProp<ViewStyle> }) {
  /* 250ms ticks (default 500): the trace glides between them on the UI
     thread, and these are the drift corrections — at 4Hz a correction lands
     before it can grow visible. */
  const player = useAudioPlayer({ uri: url }, { updateInterval: 250 })
  const status = useAudioPlayerStatus(player)

  /* Mounting is the play tap, and blur is a hard stop: a post-detail route
     can stay mounted behind the next screen in the stack. */
  React.useEffect(() => {
    try {
      if (focused) player.play()
      else player.pause()
    } catch { /* released */ }
  }, [focused, player])

  React.useEffect(() => () => {
    try { player.pause() } catch { /* released */ }
  }, [player])

  const duration = status.duration || 0
  const position = status.currentTime || 0

  const onSeek = React.useCallback((sec: number) => {
    try { void player.seekTo(sec) } catch { /* released */ }
  }, [player])

  return (
    <VoiceTransport
      seed={url}
      playing={status.playing}
      position={position}
      duration={duration}
      onToggle={() => { if (status.playing) player.pause(); else player.play() }}
      onSeek={onSeek}
      style={style}
    />
  )
}

/** Module-scope so the a11y props stay reference-stable across ticks. */

/* The transport borrows the CHAT player's trace wholesale (VoiceNote.tsx),
   because it is the proven-smooth one: the played colouring is NOT per-bar
   state but a second, pre-coloured copy of the bars inside an overflow-hidden
   overlay whose animated WIDTH is the playhead. Status ticks glide the width
   through a shared value, and a finger scrubbing at 60fps re-renders nothing. */
const styles = StyleSheet.create({
  flex: { flex: 1 },
  soundRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, marginTop: space.sm },
  /* Album pager chrome. Spelled-out absolute fill — SDK 57 removed
     StyleSheet.absoluteFillObject. */
  carouselPlayWrap: {
    position: 'absolute', top: 0, bottom: 0, start: 0, end: 0,
    alignItems: 'center', justifyContent: 'center',
  },
  carouselPlay: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chip: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    height: 20,
    paddingHorizontal: space.sm,
    borderRadius: 5,
  },
  speaker: {
    position: 'absolute',
    bottom: 10,
    end: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* Centering wrapper so the badge lands mid-frame in both the letterboxed
     reel plate and the plain 16:9 container. Spelled out — SDK 57 removed
     StyleSheet.absoluteFillObject. */
  playWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.sm2,
    paddingVertical: space.sm,
    marginTop: space.xs2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fileName: { flex: 1 },
})
