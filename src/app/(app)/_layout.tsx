/* =========================================================
   The signed-in stack.

   The auth gate lives here, once, so no screen inside has to
   check: a revoked session fires AUTH_EXPIRED at the HTTP
   layer, AuthProvider drops the user, and this redirect takes
   the user to sign-in from wherever they were.

   Every route below draws its own <Header>, so the native
   header is off throughout — see the note in ui/Screen.tsx.
   ========================================================= */
import React from 'react'
import { Redirect, Stack, usePathname, useRouter, type Href } from 'expo-router'
import * as Notifications from '@/shared/device/notifications'
import { SquareCorners, useTheme } from '@/shared/theme/ThemeProvider'
import { useAuth, useAuthGate } from '@/shared/session/AuthContext'
import { useGuestModeStatus } from '@/shared/session/guestMode'
import { GuestGateHost } from '@/features/guest/components/GuestGateHost'
import { GuestNoticeHost } from '@/features/guest/components/GuestNoticeHost'
import { resetNotice } from '@/features/guest/lib/guestNotice'
import { useGuestReplay } from '@/features/guest/hooks/useGuestReplay'
import { guestAccess } from '@/features/guest/lib/routeMap'
import { openRouteGate } from '@/features/guest/lib/gateActions'
import { ChatProvider } from '@/features/messaging/hooks/ChatContext'
import { ChatVoiceHost } from '@/features/messaging/components/chatVoicePlayer'
import { LiveShareHost } from '@/features/messaging/components/LiveShareBanner'
import { CreateHubHost, PublishQueueHost } from '@/features/create'
import { PushPromptHost } from '@/features/notifications/components/PushPromptHost'
import { ShareSheetHost } from '@/features/share/components/ShareSheetHost'
import { MediaViewerHost } from '@/features/media/viewer/MediaViewerHost'
import { PostLiveSync } from '@/features/posts/components/PostLiveSync'
import { DocumentViewerHost } from '@/features/media/document/DocumentViewerHost'
import { WelcomeCurtain } from '@/shared/ui/brand/WelcomeCurtain'
import { takeBrandMoment, type BrandMoment } from '@/shared/lib/brandMoment'
import { push } from '@/shared/push'
import { clearPendingHref, setPendingHref, takePendingHref } from '@/shared/lib/pendingRoute'
import { noteLinkOpened } from '@/shared/update/busyPort'

/* A cold deep link (push tap, URL) otherwise builds this stack with ONLY the
   target route — Android back then exits the app instead of falling home. The
   anchor puts a (tabs) screen underneath every deep-linked entry. */
export const unstable_settings = { anchor: '(tabs)' }

export default function AppLayout() {
  const gate = useAuthGate()
  const { user } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  /* GUEST MODE (docs/guest): with no session and the server switch on, this stack is shown to a person without an
     account instead of the sign-in redirect. A session that ENDS while this layout is mounted (sign-out, expiry) still
     goes to sign-in: `hadSession` below keeps that exactly as it was. */
  const guestMode = useGuestModeStatus()
  useGuestReplay()

  /* The one-time guest-mode notice belongs to the person who is signed in: it is forgotten when the session ends. */
  React.useEffect(() => { if (gate === 'deny') resetNotice() }, [gate])

  /* Channels before any notification can carry its sound; the tap router
     lives HERE because a deep link only means something once signed in.
     useLastNotificationResponse covers both a running-app tap and a cold
     start FROM a tap (the OS parks the response until JS is up). */
  React.useEffect(() => { void push.ensureChannels() }, [])

  /* Re-send the push token if the OS rotated it since last launch. Silent and
     opt-in-only — it never prompts and never enables push for someone who has
     not asked for it (see refreshPushRegistration). Gated on `gate` so it runs
     once there IS a session to register the token against: the row is keyed to
     the account and the JWT's sid. */
  const pushRefreshed = React.useRef(false)
  React.useEffect(() => {
    if (gate !== 'allow' || pushRefreshed.current) return
    pushRefreshed.current = true
    void push.refreshRegistration()
  }, [gate])
  const lastTap = Notifications.useLastNotificationResponse()
  const routedTap = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!lastTap) return
    const id = lastTap.notification.request.identifier
    if (routedTap.current === id) return
    routedTap.current = id
    const href = push.hrefFromPayload(lastTap.notification.request.content.data)
    if (href) { noteLinkOpened(); router.push(href as any) }   // no update prompt until the opened content is on screen (docs/update 4.8)
    /* Consume the tap: useLastNotificationResponse re-reads the STORED
       response, and this layout remounts on sign-out → sign-in — without the
       clear, the next session replays the previous account's destination. */
    Notifications.clearLastNotificationResponse()
  }, [lastTap, router])

  /* A URL deep link opened WITHOUT a session would otherwise be thrown away by
     the redirect below — (auth) sends everyone to (tabs) once they are in, so
     the post/paper they tapped is simply lost. Park it and replay it
     the moment there is a session.

     Only on a COLD deny: `hadSession` means this mount has already seen a live
     session, which makes the deny a sign-out or an expiry, not a stranger
     arriving on a link. Replaying there would send the NEXT account to the
     previous one's screen. */
  const hadSession = React.useRef(false)
  const parked = React.useRef(false)
  React.useEffect(() => {
    if (gate === 'allow') { hadSession.current = true; return }
    if (gate !== 'deny' || parked.current) return
    /* A guest is not parked: they are not leaving for sign-in, and their own return path is the intent store's. */
    if (!hadSession.current && (!guestMode.settled || guestMode.on)) return
    /* Latch on the FIRST deny only: the redirect below moves `pathname` on to
       /sign-in while this layout is still mounted, and parking that would send
       the user straight back to the door they just came through. */
    parked.current = true
    if (hadSession.current) { clearPendingHref(); return }
    /* '/' is the tab root — parking it would replay a push onto itself. */
    if (pathname && pathname !== '/') setPendingHref(pathname)
  }, [gate, pathname, guestMode.settled, guestMode.on])

  /* THE HAND-OVER. A session that begins while this layout is mounted is a
     sign-in or the end of sign-up — the two moments the brand should carry.
     A session that was ALREADY there on mount is a cold launch, and that one
     belongs to the boot gate's own splash, not to a second one on top of it. */
  /* meFrom() falls back to 'Member' when a profile carries no name at all —
     greeting somebody by that is worse than not greeting them. */
  const firstName = React.useMemo(() => {
    const full = String(user?.full || '').trim()
    if (!full || full === 'Member') return null
    return full.split(/\s+/)[0] || null
  }, [user?.full])

  /* THE MOMENT IS CLAIMED, NOT INFERRED.

     This used to read `useRef(gate === 'allow')` and show the curtain only
     when the layout had been mounted while signed OUT — which never happens:
     expo-router mounts this layout for the first time AFTER the session
     flips, so the ref was true on frame one and the curtain was dead code.
     The session's own cause queues the moment now (lib/brandMoment), and it
     is claimed here exactly once per mount — in a lazy state initializer,
     which runs before the first paint, because an effect would let one frame
     of the feed through underneath first. A cold start on a live session
     claims nothing and shows nothing, which is still right: the boot gate
     already gave that launch its brand. */
  const [moment] = React.useState<BrandMoment | null>(() => takeBrandMoment(['welcome', 'arrival']))
  const [greeted, setGreeted] = React.useState(false)
  const welcoming = gate === 'allow' && !!moment && !greeted

  const replayed = React.useRef(false)
  React.useEffect(() => {
    if (gate !== 'allow' || replayed.current) return
    const href = takePendingHref()
    if (!href) return
    replayed.current = true
    /* push, not replace: Home stays underneath so back has somewhere to go. */
    router.push(href as Href)
  }, [gate, router])

  if (gate === 'deny') {
    /* The answer to "may guests browse?" is in memory within 1.5 s at most; until then a blank frame, as for `loading`. */
    if (!hadSession.current && !guestMode.settled) return null
    if (guestMode.on && !hadSession.current) return <GuestShell pathname={pathname} />
    return <Redirect href="/(auth)/sign-in" />
  }
  if (gate === 'loading') return null

  /* The inbox lives here rather than at the root: it seeds three requests on
     mount, and a signed-out shell has nothing to seed them with. */
  return (
    <ChatProvider>
      {/* The ONE voice-note player, mounted once for every surface that plays
          voice media: playback survives row recycling and screen hops. See chatVoicePlayer.tsx. */}
      <ChatVoiceHost />
      <AppStack />
      {/* The "sharing your location" banner + the foreground watch behind live shares. Above the stack so it
          follows the user to every screen. */}
      <LiveShareHost />
      {/* The upload queue (binds to this account, persists, notifies) and the ONE Create hub sheet. */}
      <PublishQueueHost />
      <CreateHubHost />
      <PushPromptHost />
      {/* The one-time "people who aren't signed in can now see your public profile" sheet (guest mode, brief 5.2). */}
      <GuestNoticeHost />
      <ShareSheetHost />
      {/* POST_DELETED / POST_RESTORED from another device: the lists drop and re-insert the row live. */}
      <PostLiveSync />
      {/* THE full-screen media viewer (docs/media/BRIEF.md): avatars, covers, post media, comment images. */}
      <MediaViewerHost />
      {/* THE in-app document reader: PDFs and other files from papers, sources, answers, profiles, chats and posts. */}
      <DocumentViewerHost />
      {/* Over the stack, not instead of it: the app mounts and fetches behind
          the curtain, which is the whole point of having one. */}
      {welcoming && moment ? (
        <WelcomeCurtain kind={moment.kind} name={firstName} onDone={() => setGreeted(true)} />
      ) : null}
    </ChatProvider>
  )
}

/* The stack a guest sees: no chats, no calls, no uploads, no push, no create hub. Square everywhere (owner, 2026-12-29).
   The route guard is fail-closed: a route the guest table does not name never renders; the gate opens over Reels instead
   (never a blank screen), and a shop/store route is the "not available" screen. */
function GuestShell({ pathname }: { pathname: string }) {
  const verdict = guestAccess(pathname)
  const gated = verdict.verdict === 'gate'
  const shown = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!gated || shown.current === pathname) return
    shown.current = pathname
    openRouteGate(verdict.returnTo)
  }, [gated, verdict.returnTo, pathname])
  return (
    <SquareCorners>
      {gated ? <Redirect href="/(app)/(tabs)/reels" /> : (
        <>
          <AppStack />
          <MediaViewerHost />
        </>
      )}
      <GuestGateHost />
    </SquareCorners>
  )
}

function AppStack() {
  const t = useTheme()
  const modalIn = t.prefs.reducedMotion ? 'none' as const : 'slide_from_bottom' as const
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: t.colors.bg },
        animation: t.prefs.reducedMotion ? 'none' : 'slide_from_right',
        animationDuration: 240,
        /* Same bargain the tab bar already struck (see (tabs)/_layout): a
           covered screen stays MOUNTED but stops re-rendering. It matters more
           here than there, because three SSE streams push presence, typing and
           badge frames all day and a stack five deep was re-rendering five
           screens on every frame that arrived — four of them behind an opaque
           one. Everything that must survive being covered lives above this
           Stack (RealtimeProvider, ChatProvider, ChatVoiceHost, CallBanner) or
           is exempted by name below. */
        freezeOnBlur: true,
      }}
    >
      <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />

      {/* Immersive surfaces: they own the whole screen including the status
          bar, and the story viewer disables the swipe-back because its own
          horizontal gesture moves between authors.

          The names are the FULL route names, `/index` included. A directory
          without its own `_layout` does not collapse to the directory name,
          so `name="story/[id]"` would match nothing and the presentation would
          silently fall back to a push.

          These are also where `freezeOnBlur` is switched back OFF. A frozen
          screen stops its effects and its timers, and every surface below is
          one whose work has to outlive being covered — a sheet, a profile tap
          out of a busy chat. The rule here is: when in doubt, exempt. */}
      <Stack.Screen
        name="story/[authorId]"
        options={{
          presentation: 'fullScreenModal',
          animation: 'fade',
          gestureEnabled: false,
          /* The frame clock is a Reanimated `withTiming` on the UI thread, and
             the UI thread does not care that React is frozen: the bar would
             keep gliding while the JS that advances the deck was suspended, so
             the viewer comes back to a full bar on a frame that never turned.
             Nothing to win either — the viewer is almost always the top of the
             stack, not the thing five screens down. */
          freezeOnBlur: false,
        }}
      />
      <Stack.Screen name="post/[id]/media" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
      {/* The story camera — the same constraint reels/compose documents (a
          camera in an iOS card sheet cannot reach the status bar), and until
          this entry it was the ONE composer arriving as a sideways push. */}
      <Stack.Screen name="story/compose" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />

      {/* Sheets that are real routes, so they are deep-linkable and the
          hardware back button dismisses them.

          `animation` is spelled out because a modal without one inherits the
          stack's slide_from_right on Android, and then the composer enters
          like a push — the motion has to keep saying "you are interrupting
          yourself", not "you are going somewhere". Spelling it out costs the
          inherited reduced-motion cut, so that branch is spelled out too. */}
      <Stack.Screen name="compose" options={{ presentation: 'modal', animation: modalIn }} />
      <Stack.Screen name="report" options={{ presentation: 'modal', animation: modalIn }} />
      {/* The post share sheet rides the research one's exact grammar
          (research/_layout): a detented form sheet with a grabber — a share
          sheet slides up over the post, it does not push it away. */}
      <Stack.Screen
        name="post/[id]/share"
        options={{ presentation: 'formSheet', sheetAllowedDetents: [0.62, 0.95], sheetGrabberVisible: true, animation: modalIn }}
      />
    </Stack>
  )
}
