/* =========================================================
   The conversation.

   The hard parts live in ./components/chat/useThread.ts — the
   ascending Snowflake-ordered store, cursor paging backwards,
   gap sync on every reconnect, optimistic sends and the delta
   application of every live frame. What lives here is the
   screen's own contract:

   · setActiveConversation(id) on FOCUS and null on BLUR. Without
     it every message arriving in the thread you are reading
     bumps the tab badge, and the badge never comes back down
     because the read marker has already fired.
   · The read marker is debounced and only ever moves FORWARD,
     and only while the app is in the foreground. A thread open
     behind a lock screen has not been read.
   · The composer is disabled from the PERMISSION MATRIX, not
     from a failed send. Being told "only admins can post" after
     typing three sentences is the worst version of that.
   · Every send failure keeps the bubble, the draft and the
     text. A 429 counts down; a policy rejection offers no retry
     at all, because retrying it produces the same rejection.
   · THE LIST IS THE HOT PATH. `renderRow` must stay
     identity-stable across an arriving message, so nothing
     object-shaped may enter its dependency array — least of all
     `convo`, which ChatContext patches on every `message.new`
     and every `receipt.read`. The bubbles take the four scalars
     derived below instead. Five row shapes share the list, so
     `getItemType` is not optional: without it FlashList pools
     them together and a day divider hands its React key to a
     MessageBubble, tearing down the whole subtree on recycle.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { AppState, StyleSheet, View, useWindowDimensions, type AppStateStatus } from 'react-native'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import * as Clipboard from '@/shared/device/clipboard'
/* /legacy, not the root: SDK 57's root export turned the classic calls
   (`presentContactPickerAsync`, `presentFormAsync`) into throwing stubs —
   sharing a contact died at the tap. Same migration as expo-file-system. */
import * as Contacts from '@/shared/device/contacts-legacy'
import * as DocumentPicker from '@/shared/device/document-picker'
import * as ImagePicker from '@/shared/device/image-picker'
import { openDocument } from '@/features/media/document/documentViewerBus'
import { isDocument } from '@/features/media/document/documentKind'
import * as Sharing from '@/shared/device/sharing'
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { api, codeOf, errorText, isNetworkError, isNotFound , assetUrl, gtId, isTmpId, maxId } from '@/shared/api'
import { useAuth } from '@/shared/session/AuthContext'
import {
  useChatActions, useChatRequests, useChatSettings, useConversation,
} from '@/features/messaging/hooks/ChatContext'
import { usePresence, useTyping, type TypingState } from '@/shared/realtime/RealtimeContext'
import { chatVoice, setVoiceQueue } from '@/features/messaging/components/chatVoicePlayer'
import { mt } from '@/features/textmod'
import { chatError } from '@/features/messaging/services/chatErrors'
import { isNsfwBlocked } from '@/features/moderation/services/moderationLabels'
import { toLocalFile } from '@/features/media/services/localFile'
import { useChatSkin } from '@/features/messaging/services/chatPrefs'
import { prepareUploads } from '@/features/media/services/mediaTier'
import { checkAssets } from '@/features/media/services/fileMeta'
import { offerVideoTooLarge } from '@/features/media/services/videoTrim'
import { toUploadFile } from '@/shared/platform/files'
import { useEvent } from '@/shared/hooks/useAsync'
import { useCooldown } from '@/shared/hooks/useCooldown'
import { useDockInset } from '@/shared/hooks/useDockInset'
import { tp } from '@/features/notifications/lib/text'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { announce } from '@/shared/theme/announce'
import { rule, space } from '@/shared/theme/tokens'
import {
  ActionSheet, Avatar, Button, ConfirmSheet, Field, Header, Icon, Screen, Sheet,
  Spinner, Text, Touchable, fireHaptic, toast, useSheetState,
} from '@/shared/ui'
import { AttachTray, PollComposer, type AttachKind, type DraftPoll } from '@/features/messaging/components/AttachTray'
import { useConversationMembers } from '@/features/messaging/hooks/queries'
import { MessageRequestProvider, useNetworkKind } from '@/features/messaging/services/mediaPolicy'
import { ReportSheet } from '@/features/messaging/components/ReportSheet'
import { PollVotersSheet } from '@/features/messaging/components/PollVotersSheet'
import { AttachPreviewSheet } from '@/features/messaging/components/AttachPreviewSheet'
import { clearAttachmentDraft, loadAttachmentDraft, peekAttachmentDraft, saveAttachmentDraft, type AttachmentDraft } from '@/features/messaging/services/attachmentDraft'
import { clearTextDraft, getTextDraft, newerDraft, setTextDraft } from '@/features/messaging/services/textDrafts'
import { DateTimeField, whenLabel } from '@/features/messaging/components/DateTimeField'
import { LocationShareSheet } from '@/features/messaging/components/LocationShareSheet'
import { kindOfFile } from '@/features/messaging/lib/chatLimits'
import { Composer } from '@/features/messaging/components/Composer'
import { MessageBubble } from '@/features/messaging/components/MessageBubble'
import { EmojiSheet } from '@/features/messaging/components/EmojiPicker'
import { MessageMenu, type MessageAction } from '@/features/messaging/components/MessageActionSheet'
import { PinBar } from '@/features/messaging/components/PinBar'
import { DayDivider, SystemNote, UnreadDivider } from '@/features/messaging/components/SystemNote'
import { TypingRow } from '@/features/messaging/components/TypingRow'
import { dayKey, presenceLine, typingSentence } from '@/features/messaging/components/format'
import { layoutMessages, localDayKey, type Msg as LayoutMsg } from '@/features/messaging/lib/layoutMessages'
import { requestPushPrompt } from '@/features/notifications/lib/pushPromptBus'
import {
  canSend, composerBlockReason, isAdmin, slowModeFor,
} from '@/features/messaging/components/permissions'
import { ChatErrorState, ThreadSkeleton } from '@/features/messaging/components/states'
import { useThread } from '@/features/messaging/components/useThread'
import { useUserDirectory } from '@/features/messaging/components/userDirectory'
import type { RecordingResult } from '@/features/messaging/components/VoiceRecorder'

const RUN_GAP_MS = 5 * 60 * 1000
/* Under the server's 6s typing TTL and above the provider's 3s POST
   throttle, so a re-signal always lands before the peer's indicator dies and
   never floods the wire. */
const ACTIVITY_KEEPALIVE_MS = 4000
const DRAFT_DEBOUNCE_MS = 1200

type Row =
  | { type: 'day'; key: string; iso: string }
  | { type: 'unread'; key: string; count?: number }
  | { type: 'system'; key: string; message: any }
  | { type: 'msg'; key: string; message: any; runStart: boolean; runEnd: boolean }

/* ---------------------------------------------------------
   The two live leaves. They hold the typing/presence store
   subscriptions so those frames — the highest-frequency
   traffic an open thread sees — re-render a caption and a
   footer row, never the screen component around the list.
   --------------------------------------------------------- */

const ThreadSubtitle = React.memo(function ThreadSubtitle({
  convId, isGroup, memberCount, peerId, lastSeenVisible, nameOf,
}: {
  convId: string
  isGroup: boolean
  memberCount: number
  peerId: string | null
  lastSeenVisible: boolean
  nameOf: (id: any) => string
}) {
  const typers: TypingState[] = useTyping(convId)
  /* Per-key: only THIS peer's presence flips re-render the caption. */
  const peerPresence = usePresence(peerId)
  const typingLine = typingSentence(typers, nameOf, isGroup)
  const text = typingLine
    || (isGroup
      ? `${memberCount} members`
      : presenceLine(peerPresence, lastSeenVisible))
  if (!text) return null
  return (
    <Text variant="caption" tone={typingLine ? 'accent' : 'muted'} numberOfLines={1} align="ui">
      {text}
    </Text>
  )
})

const ThreadTypingFooter = React.memo(function ThreadTypingFooter({
  convId, nameOf, isGroup,
}: { convId: string; nameOf: (id: any) => string; isGroup: boolean }) {
  const typers = useTyping(convId)
  if (!typers.length) return null
  return <TypingRow typers={typers} nameOf={nameOf} isGroup={isGroup} />
})

/* Module scope, so both survive every render of the screen.

   `getItemType` is the one that matters here. FlashList's recycle pools are
   keyed by item type (RenderStackManager.recycleKeyPools) and a React key is
   recycled when the stable id OR the type changes. Without this, five row
   shapes share one pool: scrolling past a day divider hands its key to a
   message index, React sees <DayDivider> become <MessageBubble> at the same
   key, and tears the whole subtree down — the GestureDetector and its
   handlers, three shared values, the avatar's image, MediaGrid, ReactionChips
   — instead of swapping props on a mounted bubble. A thread has a divider
   every calendar day plus a system note per membership change, so on a fast
   scroll back through history that fired constantly. */
const keyExtractor = (item: Row) => item.key
const getItemType = (item: Row) => item.type

/* A conversation deleted under the reader is an ANSWER, not a failure, and
   ChatErrorState's 404 branch already has the right words for one — so the
   gone case is handed the shape that branch tests for rather than growing a
   second copy of the same empty state. */
const CONVERSATION_GONE = { status: 404 }

export default function ConversationScreen() {
  const t = useTheme()
  const c = t.colors
  const { t: tr, i18n } = useTranslation()
  const router = useRouter()
  const { id, jump } = useLocalSearchParams<{ id: string; jump?: string }>()
  const convId = String(id)

  const { user } = useAuth()
  /* The message whose "more reactions" grid is open (docs/chat/BRIEF.md §14). */
  const [reactPicker, setReactPicker] = React.useState<any>(null)
  const myId = user?.id ? String(user.id) : null

  const {
    getConvo, trackPresence, sendTyping, setActiveConversation,
  } = useChatActions()
  const chatSettings = useChatSettings()
  const { requests } = useChatRequests()
  const skin = useChatSkin()
  const dir = useUserDirectory()
  const thread = useThread(convId, myId)
  /* The select bar REPLACES the composer at the bottom edge, so it inherits
     the composer's duty: Android is edge-to-edge and a 56pt bar with no inset
     puts Delete under the gesture pill (DESIGN.md §8). Same hook the Composer
     uses, so the two docks agree while the keyboard is up. */
  const dock = useDockInset()

  const listRef = React.useRef<FlashListRef<Row>>(null)
  const [convo, setConvo] = React.useState<any>(() => getConvo(convId))
  const [convoError, setConvoError] = React.useState<any>(null)
  /* What I may do in this group (media / links / polls / invites …) — from the server, so the attach tray and the mic
     never offer a lever that would 403. Refetched when the group's settings or my role change. */
  const [groupPerms, setGroupPerms] = React.useState<Partial<import('@/features/messaging/types/chatPlus').MyGroupPermissions> | null>(null)
  const settingsKey = JSON.stringify(convo?.settings ?? null) + String(convo?.myRole ?? '')
  const perms = convo?.isGroup ? groupPerms : null

  /* Offline queue: a send that failed because the NETWORK was down (voice note, files, text) is retried by itself the
     moment the connection comes back — the bubble stays visible as "failed — tap to retry" until then. Server
     refusals (blocked, too large, policy) are never retried: only transport failures are. */
  const net = useNetworkKind()
  const prevNet = React.useRef(net)
  React.useEffect(() => {
    if (prevNet.current === 'none' && net !== 'none') {
      for (const m of thread.messages) if (m.failed && isNetworkError(m._error)) void thread.retry(String(m.id))
    }
    prevNet.current = net
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the connectivity edge only
  }, [net])

  /* Unread + MENTION counts and the two jump targets ("first unread", "my mention"). Groups only; refreshed when a
     message arrives so the chips stay truthful while the thread is open. */
  const [counters, setCounters] = React.useState<import('@/features/messaging/types/chatPlus').Counters | null>(null)
  const lastMsgKey = thread.messages.length ? String(thread.messages[thread.messages.length - 1].id) : ''
  React.useEffect(() => {
    if (!convo?.isGroup) return
    let alive = true
    api.chatPlus.groups.counters(convId).then(c => { if (alive) setCounters(c) }).catch(() => {})
    return () => { alive = false }
  }, [convId, convo?.isGroup, lastMsgKey])
  /* BF1: the conversation itself now carries the mention counter and both jump targets (CHAT_GROUPS.md §12), so the
     chips work in every chat type and without the extra call; the group counters stay as the fallback for an
     older server that does not send them. */
  const groupCounters = React.useMemo(() => {
    const fromConvo = convo && (convo.unreadMentionCount > 0 || convo.firstUnreadMentionMessageId != null)
      ? { mentions: convo.unreadMentionCount, firstMentionMessageId: convo.firstUnreadMentionMessageId }
      : null
    if (fromConvo && counters === null) return fromConvo
    return convo?.isGroup ? counters : fromConvo
  }, [convo, counters])
  /* "Jump to first unread": captured once when the thread opens — the read marker moves as soon as the newest rows
     are on screen, which would otherwise make the chip vanish before it can be used. */
  const [unreadJump, setUnreadJump] = React.useState<{ convId: string; after: string | null; count: number } | null>(null)
  if (convo && (!unreadJump || unreadJump.convId !== convId)) {
    setUnreadJump({ convId, after: convo.jumpToUnreadAfterMessageId ?? null, count: convo.unreadCount ?? 0 })
  }
  const showUnreadJump = !!unreadJump?.after && (unreadJump?.count ?? 0) >= 10
  React.useEffect(() => {
    if (!convo?.isGroup) return
    let alive = true
    api.chatPlus.groups.settings(convId).then(v => { if (alive) setGroupPerms(v.myPermissions) }).catch(() => { /* older server: no gating beyond the 403s */ })
    return () => { alive = false }
  }, [convId, convo?.isGroup, settingsKey])

  /* Group roster for the @mention picker (groups only — a DM has no one to mention). */
  const membersQ = useConversationMembers(convo?.isGroup ? convId : null)
  const mentionCandidates = React.useMemo(
    () => (convo?.isGroup
      ? membersQ.items
          .filter((m: any) => String(m.userId) !== String(myId))
          .map((m: any) => ({ userId: String(m.userId), handle: m.handle, fullName: m.fullName, _author: m._author }))
      : undefined),
    [convo?.isGroup, membersQ.items, myId],
  )
  const [pinIndex, setPinIndex] = React.useState(0)
  const [reply, setReply] = React.useState<any>(null)
  const [editing, setEditing] = React.useState<any>(null)
  /* This device's copy paints first (offline-safe, textDrafts.ts); the server's replaces it only when newer. */
  const [draft, setDraft] = React.useState<string | undefined>(() => getTextDraft(convId)?.body)
  const [highlight, setHighlight] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [permanentBlock, setPermanentBlock] = React.useState<string | null>(null)
  const [lastSentAt, setLastSentAt] = React.useState<number | null>(null)
  const [selectMode, setSelectMode] = React.useState(false)
  const [selected, setSelected] = React.useState<string[]>([])
  const [atBottom, setAtBottom] = React.useState(true)
  const [jumping, setJumping] = React.useState(false)
  const [localReactions, setLocalReactions] = React.useState<Record<string, string>>({})
  const [cooldown, startCooldown] = useCooldown()

  const menu = useSheetState<{ message: any; y: number; height: number; mode: 'full' | 'reactOnly' }>()
  const tray = useSheetState()
  const pollSheet = useSheetState()
  /* One confirmation for every delete: the select bar's bulk "for me" and the
     long-press menu's single message, which keeps the scope it was given. */
  const deleteSheet = useSheetState<{ ids: string[]; scope: 'me' | 'everyone' }>()
  const scheduleSheet = useSheetState<string>()
  const reportSheet = useSheetState<any>()

  const draftTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const draftDirty = React.useRef(false)

  /* The unread rule is captured ONCE. Recomputing it as messages are read
     would make the divider crawl down the screen while you look at it. */
  const unreadAnchor = React.useRef<string | null>(null)

  /* ---------------- conversation ---------------- */

  const loadConvo = React.useCallback(() => {
    api.chat.conversations.get(convId)
      .then((fresh: any) => {
        if (!fresh) return
        setConvo(fresh)
        setConvoError(null)
        if (unreadAnchor.current === null) unreadAnchor.current = fresh.lastReadMessageId ?? ''
      })
      .catch(e => { if (!getConvo(convId)) setConvoError(e) })
  }, [convId, getConvo])

  React.useEffect(loadConvo, [loadConvo])

  /* Keep the header and the composer live. `member.changed` patches myRole and
     myStatus straight into the provider's row, and `receipt.read` persists the
     peer's marker there — reading that row is what stops every "Seen" tick
     rolling back to "Delivered" the moment you leave and return. Subscribed
     per KEY rather than calling getConvo(): it reacts to those frames like
     watching the inbox array did, without this screen rendering for every
     OTHER conversation's traffic the way the array subscription made it. */
  const cachedConvo = useConversation(convId)
  /* GUARDED. ChatContext patches that row on every `message.new` and every
     `receipt.read`, so `cachedConvo` gets a fresh identity several times a
     second in a busy thread. Merging it unconditionally minted a new `convo`
     each time, which recreated renderRow and missed the memo on every visible
     bubble — a cosmetic frame repainting the whole viewport. Merge only when a
     field the merge would actually change has moved. */
  React.useEffect(() => {
    if (!cachedConvo) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- merges a realtime/cache update into the conversation when its source changes
    setConvo((prev: any) => {
      /* The peer receipt markers ride ONLY the single GET and live receipt
         frames — inbox list rows carry them as null (the backend's inbox
         mapper never populates them). A raw spread of the store row therefore
         rolled every "Seen" tick back to "Sent" whenever the row was
         rewritten (each message.new, each reconnect's inbox refresh). Fold
         the markers forward instead, and only then decide whether the merge
         changed anything at all. */
      const fold = {
        peerLastReadMessageId: maxId(prev?.peerLastReadMessageId, (cachedConvo as any).peerLastReadMessageId),
        peerLastDeliveredMessageId: maxId(prev?.peerLastDeliveredMessageId, (cachedConvo as any).peerLastDeliveredMessageId),
      }
      if (prev
        && fold.peerLastReadMessageId === prev.peerLastReadMessageId
        && fold.peerLastDeliveredMessageId === prev.peerLastDeliveredMessageId
        && Object.keys(cachedConvo).every(k =>
          k in fold || prev[k] === (cachedConvo as any)[k])) return prev
      return { ...prev, ...cachedConvo, ...fold }
    })
  }, [cachedConvo])

  /* Arrivals in the thread you are LOOKING at must not bump the badge; the
     read marker will clear them a moment later either way. The ref mirrors
     focus for the AppState listener below, which cannot take a hook. */
  const focusedRef = React.useRef(false)
  useFocusEffect(React.useCallback(() => {
    focusedRef.current = true
    setActiveConversation(convId)
    return () => {
      focusedRef.current = false
      setActiveConversation(null)
    }
  }, [convId, setActiveConversation]))

  /* Leaving the conversation ENDS whatever voice note is playing. The player
     is screen-level and deliberately outlives scrolling, list recycling and
     the hop to pinned / starred / media — all of those are pushed on TOP of
     this screen, which stays mounted underneath. Being popped is the one case
     that is not a hop: the bubbles that own the transport are gone, so nothing
     is left on screen to pause a note that is still talking. Unmount, not
     blur, for exactly that reason. */
  React.useEffect(() => () => chatVoice.stop(), [])

  React.useEffect(() => {
    if (convo?.peer?.id) {
      dir.watchUsers([convo.peer.id])
      trackPresence([convo.peer.id])
    }
  }, [convo?.peer?.id, dir, trackPresence])

  React.useEffect(() => {
    dir.watchUsers(thread.messages.map(m => m.senderId))
  }, [thread.messages, dir])

  /* The open thread's voice notes feed the player's auto-play-next: when one ends, the next UNPLAYED note from the
     same sender (in order) starts by itself. Cleared on leave so another conversation's queue can never leak in. */
  React.useEffect(() => {
    setVoiceQueue(thread.messages
      .filter((m: any) => !m.deleted && !isTmpId(m.id))
      .flatMap((m: any) => (m.media || [])
        .filter((x: any) => x.kind === 'VOICE' && x.url)
        .map((x: any) => ({ id: String(m.id), url: x.url, hintMs: x.durationMs, senderId: m.senderId }))))
    return () => setVoiceQueue([])
  }, [thread.messages])

  /* ---------------- draft ---------------- */

  React.useEffect(() => {
    api.chat.drafts.get(convId)
      /* A 404 is the documented "no draft" answer and chat.js already swallows
         it, so anything reaching here is a real failure and costs one draft. */
      .then((d: any) => {
        const pick = newerDraft(getTextDraft(convId), d)
        if (pick?.source === 'server') { setDraft(pick.body); setTextDraft(convId, pick.body) }
        else if (pick?.source === 'local') api.chat.drafts.save(convId, { body: pick.body }).catch(() => {})
      })
      .catch(() => {})
  }, [convId])

  /* useEvent, not useCallback: a `reply?.id` dependency would mint a fresh
     handler on every reply change and break the memo'd Composer. */
  const onDraftChange = useEvent((body: string) => {
    setTextDraft(convId, body, reply?.id ?? null)
    draftDirty.current = true
    if (draftTimer.current) clearTimeout(draftTimer.current)
    draftTimer.current = setTimeout(() => {
      draftDirty.current = false
      if (body.trim()) api.chat.drafts.save(convId, { body, replyToId: reply?.id }).catch(() => {})
      else api.chat.drafts.discard(convId).catch(() => {})
    }, DRAFT_DEBOUNCE_MS)
  })

  React.useEffect(() => () => { if (draftTimer.current) clearTimeout(draftTimer.current) }, [])

  /* ---------------- rows ---------------- */

  const pinnedSet = React.useMemo(
    () => new Set(thread.pinnedList.map((p: any) => String(p.id))),
    [thread.pinnedList],
  )

  /* `_pinned` is stamped HERE, not in renderRow: the stamped object's identity
     then survives every render in which messages and pins are untouched, which
     is what lets MessageBubble's memo hold for pinned rows too. The WeakMap
     keeps that promise across REBUILDS as well — keyed by the stored message
     object, so a clone is minted once per message identity, not once per
     arriving frame (which broke the memo for every visible pinned bubble). */
  const pinnedClones = React.useRef(new WeakMap<any, any>())

  /* This memo re-runs on EVERY frame of the open conversation (its dep is the
     whole message window), so the per-message time maths reads the `_ts` and
     `_day` stamps useThread bakes at ingest — parsing ISO dates here again
     cost ~4 parses per loaded message per frame. */
  /* Grouping is the pure, unit-tested layoutMessages (brief §16.1): same sender + same local day + within the gap. Its own
     memo (not inside msgRows) so the row builder below stays the only place that touches refs. */
  const layout = React.useMemo(() => layoutMessages(
    thread.messages.map((x: any) => ({
      id: String(x.id), senderId: String(x.senderId), createdAt: x._ts ?? Date.parse(x.createdAt),
      kind: x.isSystem ? 'system' : 'user',
    } as LayoutMsg)),
    { meId: String(myId), isGroup: !!convo?.isGroup, groupGapMs: RUN_GAP_MS, dayKey: localDayKey },
  ), [thread.messages, myId, convo?.isGroup])

  const msgRows = React.useMemo<Row[]>(() => {
    const out: Row[] = []
    let lastDay = ''
    let unreadPlaced = false
    // eslint-disable-next-line react-hooks/refs -- the unread anchor is captured once when the chat opens; reading it must not re-render the list
    const anchor = unreadAnchor.current

    for (let i = 0; i < thread.messages.length; i++) {
      const m = thread.messages[i]
      const day = m._day ?? dayKey(m.createdAt)
      if (day && day !== lastDay) {
        lastDay = day
        out.push({ type: 'day', key: `d-${day}`, iso: m.createdAt })
      }

      if (!unreadPlaced && anchor && String(m.senderId) !== String(myId) && gtId(m.id, anchor)) {
        unreadPlaced = true
        let unreadCount = 0
        for (let j = i; j < thread.messages.length; j++) if (!thread.messages[j].isSystem && String(thread.messages[j].senderId) !== String(myId)) unreadCount++
        out.push({ type: 'unread', key: 'unread', count: unreadCount })
      }

      if (m.isSystem) { out.push({ type: 'system', key: String(m.id), message: m }); continue }

      const lay = layout[i]

      let row = m
      if (pinnedSet.has(String(m.id))) {
        // eslint-disable-next-line react-hooks/refs -- render-time identity cache: keeps pinned row clones referentially stable for FlashList
        row = pinnedClones.current.get(m)
        // eslint-disable-next-line react-hooks/refs -- render-time identity cache: keeps pinned row clones referentially stable for FlashList
        if (!row) { row = { ...m, _pinned: true }; pinnedClones.current.set(m, row) }
      }

      out.push({
        type: 'msg',
        key: String(m.id),
        message: row,
        runStart: lay.position === 'first' || lay.position === 'single',
        runEnd: lay.position === 'last' || lay.position === 'single',
      })
    }

    return out
  }, [thread.messages, pinnedSet, myId, layout])

  /* The typing row moved OUT of the data entirely — it renders as the list
     footer, whose leaf holds the useTyping subscription. A typing frame now
     re-renders that footer (and the header subtitle leaf), never this
     1300-line screen body. */
  const rows = msgRows

  /* ---------------- read marker ---------------- */

  const newestId = React.useMemo(() => {
    for (let i = thread.messages.length - 1; i >= 0; i--) {
      if (!isTmpId(thread.messages[i].id)) return String(thread.messages[i].id)
    }
    return null
  }, [thread.messages])

  /* FOCUS-gated: this screen can exist without ever having been opened —
     router.prefetch mounts it under the inbox to warm the thread — and a
     mount-time mark would clear an unread count the user never looked at.
     markReadUpTo's own AppState guard covers backgrounding; focus covers
     "mounted but not the screen on top". */
  const focused = useIsFocused()
  const markReadUpTo = thread.markReadUpTo
  React.useEffect(() => {
    if (focused && atBottom && newestId) markReadUpTo(newestId)
  }, [focused, atBottom, newestId, markReadUpTo])

  /* Spoken arrival for the OPEN thread (VoiceOver): the app-wide banner
     rightly suppresses itself here — you are looking at the thread — which
     left reader users with no arrival signal at all; the typing dots are
     decorative. announce() is normally the toast layer's alone (its header);
     this is the sanctioned second voice for the same reason the banners got
     one, and it queues rather than interrupts. Seeded on mount so history is
     never read back. */
  const lastSpoken = React.useRef<string | null>(null)
  React.useEffect(() => {
    const m = thread.messages[thread.messages.length - 1]
    if (!m || isTmpId(m.id) || String(m.senderId) === String(myId)) return
    const id = String(m.id)
    if (lastSpoken.current === id) return
    const seeding = lastSpoken.current === null
    lastSpoken.current = id
    if (seeding || !focused) return
    announce(`${dir.nameOf(m.senderId) || 'New message'}: ${m.limited === true ? mt('en', 'mod.limitedReader') : (m.body || 'sent an attachment')}`)
  }, [thread.messages, focused, myId, dir])

  /* A message can land while the app is BACKGROUNDED with the stream still
     alive: the row merges, `newestId` settles, the effect above fires — and
     markReadUpTo correctly refuses (you cannot read what you cannot see). On
     resume nothing re-triggers it, so the thread sat read on screen but
     unread on the server, badge stuck, sender never getting the receipt. The
     foreground transition is that missing trigger; refs keep the listener
     identity-stable. */
  const newestIdRef = React.useRef<string | null>(null)
  React.useEffect(() => { newestIdRef.current = newestId }, [newestId])
  React.useEffect(() => {
    let last: AppStateStatus = AppState.currentState
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && last !== 'active' && focusedRef.current && atBottomRef.current && newestIdRef.current) {
        markReadUpTo(newestIdRef.current)
      }
      last = next
    })
    return () => sub.remove()
  }, [markReadUpTo])

  /* ---------------- jump ---------------- */

  /* The scroll is deferred through state rather than done inline: paging
     toward a message mutates the store, and the `rows` this callback closed
     over is the list from BEFORE that page landed — looking the index up here
     would always miss on exactly the case the jump exists for. */
  const [pendingScroll, setPendingScroll] = React.useState<string | null>(null)

  const scrollToMessage = React.useCallback(async (messageId: string) => {
    setHighlight(String(messageId))
    setTimeout(() => setHighlight(null), 1000)
    if (!thread.has(messageId)) {
      setJumping(true)
      const found = await thread.pageToward(messageId)
      setJumping(false)
      /* Past the paging window: fetch it alone so the quoted content can at
         least be shown rather than nothing. */
      if (!found) await thread.hydrate(messageId).catch(() => null)
    }
    setPendingScroll(String(messageId))
    /* The stable methods, not `thread` — its identity tracks the messages. */
  }, [thread.has, thread.pageToward, thread.hydrate])

  React.useEffect(() => {
    if (!pendingScroll) return
    const index = rows.findIndex(r => r.type === 'msg' && r.key === pendingScroll)
    if (index < 0) return
    void listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 })
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot scroll request after the list performed it
    setPendingScroll(null)
  }, [pendingScroll, rows])

  const jumpedTo = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!jump || thread.loading || jumpedTo.current === String(jump)) return
    jumpedTo.current = String(jump)
    void scrollToMessage(String(jump))
  }, [jump, thread.loading, scrollToMessage])

  /* ---------------- sending ---------------- */

  const handleSendError = React.useCallback((e: any) => {
    const code = codeOf(e)
    if (startCooldown(e)) return
    if (isNsfwBlocked(e)) {
      /* The failed bubble itself renders the gate's message with its Remove
         affordance (MessageBubble) — a toast on top would double-report, and
         the progress bar has already stood down in sendAssets' finally.
         MEDIA_MODERATION_UNAVAILABLE deliberately falls through: it is
         transient, so the bubble keeps its tap-to-retry chip and the toast
         carries the server's "try again in a moment". */
      return
    }
    if (code === 'BLOCKED' || code === 'REQUEST_LIMIT_REACHED') {
      setPermanentBlock(chatError(e, 'You can’t message this account.'))
      return
    }
    if (code === 'CONTENT_BLOCKED_BY_POLICY' || code === 'CONTENT_REJECTED') {
      /* No retry affordance: the same body produces the same rejection. */
      setNotice(errorText(e, 'This message was not sent.'))
      return
    }
    if (code === 'READ_ONLY' || code === 'ADMINS_ONLY' || code === 'NOT_A_MEMBER') {
      setPermanentBlock(chatError(e, 'You can’t post here.'))
      return
    }
    toast.error(chatError(e, 'Could not send'))
  }, [startCooldown])

  const doSend = React.useCallback(async (body: string) => {
    setNotice(null)
    const replyToId = reply?.id ?? null
    setReply(null)
    try {
      await thread.send({ body, replyToId })
      setLastSentAt(Date.now())
      requestPushPrompt('first_message')   // a good moment to offer notifications (never at launch) — the host decides (cooldown, OS state)
      /* Never re-save a draft you have just sent — the server clears the row on
         send and a late debounce would bring it straight back. */
      if (draftTimer.current) clearTimeout(draftTimer.current)
      clearTextDraft(convId)
      api.chat.drafts.discard(convId).catch(() => {})
    } catch (e) { handleSendError(e) }
  }, [thread, reply?.id, convId, handleSendError])

  const doEdit = React.useCallback(async (body: string) => {
    const target = editing
    setEditing(null)
    if (!target) return
    /* Saved without a change: nothing to send, and nothing to mark "edited". */
    if (body.trim() === String(target.body || '').trim()) return
    try { await thread.edit(target.id, body) }
    catch (e) { toast.error(chatError(e, 'Could not edit this message')) }
  }, [editing, thread])

  /* An upload runs for as long as the file is large and the uplink is slow —
     far past the ~6s typing TTL — so a ONE-SHOT activity signal showed
     "sending a photo…" briefly, went blank mid-transfer, and never came back.
     Re-signal on an interval while the send is in flight; the provider's
     throttle collapses these to one POST per 3s. One slot, latest activity
     wins — the same contract the one-shot stop already had for overlapping
     sends. */
  /* Live upload progress for the bar above the composer; null when idle.
     The AbortController lets its ✕ cancel the send mid-flight. */
  const [upProgress, setUpProgress] = React.useState<number | null>(null)
  const upAbort = React.useRef<AbortController | null>(null)
  const activityTimer = React.useRef<ReturnType<typeof setInterval> | null>(null)
  const startActivity = React.useCallback((activity: string) => {
    sendTyping(convId, true, activity)
    if (activityTimer.current) clearInterval(activityTimer.current)
    activityTimer.current = setInterval(() => sendTyping(convId, true, activity), ACTIVITY_KEEPALIVE_MS)
  }, [convId, sendTyping])
  const stopActivity = React.useCallback(() => {
    if (activityTimer.current) { clearInterval(activityTimer.current); activityTimer.current = null }
    sendTyping(convId, false)
  }, [convId, sendTyping])
  React.useEffect(() => () => { if (activityTimer.current) clearInterval(activityTimer.current) }, [])

  const sendAssets = React.useCallback(async (rawAssets: any[], activity: string, caption?: string, viewOnce?: boolean) => {
    /* Fail fast on doomed files (size caps / blocked types) BEFORE any bytes
       move — the server re-checks everything authoritatively. */
    const { ok: assets, rejected } = checkAssets(rawAssets, 'chat')
    rejected.forEach(v => {
      if (v.code === 'VIDEO_TOO_LARGE') {
        /* The 30 MiB rule: offer to trim to fit, then send the trimmed clip through this same path. */
        offerVideoTooLarge({
          asset: v.asset as any, bytes: v.bytes || 0, context: 'chat',
          // eslint-disable-next-line react-hooks/immutability -- deferred self/forward reference: the callback runs later, after the function it calls is declared
          onAsset: a => { void sendAssets([a], activity, caption) },
          onProblem: m => toast.warn(m),
        })
        return
      }
      toast.warn(`${v.asset.fileName || v.asset.name || 'File'}: ${v.reason}`)
    })
    if (!assets.length) return
    startActivity(activity)
    const files = assets.map(a => toUploadFile(a))
    const optimisticMedia = assets.map((a: any) => {
      /* The preview strip can mix photos, clips and documents in ONE message, so the placeholder's kind comes from
         the file itself rather than assuming everything is a picture. */
      const kind = kindOfFile(a.mimeType || (typeof a.type === 'string' && a.type.includes('/') ? a.type : ''), a.fileName || a.name)
      return {
        kind: kind === 'AUDIO_FILE' ? 'FILE' : kind,
        url: a.uri,
        thumbnailUrl: kind === 'IMAGE' || kind === 'VIDEO' ? a.uri : null,
        width: a.width ?? null,
        height: a.height ?? null,
        fileName: a.fileName || a.name || '',
        bytes: a.fileSize ?? a.size ?? 0,
        mime: a.mimeType || '',
      }
    })
    const controller = new AbortController()
    upAbort.current = controller
    setUpProgress(0)
    try {
      await thread.sendFiles({
        files, optimisticMedia, replyToId: reply?.id ?? null, body: caption || undefined,
        onProgress: setUpProgress, signal: controller.signal,
        viewOnce: viewOnce && files.length === 1 ? true : undefined,
      })
    }
    catch (e: any) { if (e?.name !== 'AbortError') handleSendError(e) }
    finally { setUpProgress(null); upAbort.current = null; stopActivity(); setReply(null); setLastSentAt(Date.now()) }
  }, [thread, reply?.id, startActivity, stopActivity, handleSendError])

  const locationSheet = useSheetState()

  /* Picks land in the preview strip first (reorder / remove / one caption / limits judged up front). */
  const [preview, setPreview] = React.useState<{ assets: any[]; activity: string; caption?: string } | null>(null)
  /* Picks that were not sent (the strip was closed, or the app died): offered back above the composer. */
  const [attachDraft, setAttachDraft] = React.useState<AttachmentDraft | null>(null)
  React.useEffect(() => {
    let live = true
    loadAttachmentDraft(convId).then(d => { if (live) setAttachDraft(d) }).catch(() => {})
    return () => { live = false }
  }, [convId])
  const resumeAttachDraft = () => {
    const d = attachDraft
    if (!d) return
    setAttachDraft(null)
    setPreview({ assets: d.assets, activity: d.activity, caption: d.caption })
  }
  const discardAttachDraft = () => { clearAttachmentDraft(convId); setAttachDraft(null) }
  /* The strip's live state (its own order, removals and caption), so "Add more" keeps the user's edits. */
  const stripRef = React.useRef<{ items: any[]; caption: string } | null>(null)
  /* Adding more: an iOS picker cannot present over an open sheet, so the sheet steps aside, the picker runs, and the
     sheet comes back holding the old picks plus the new ones. */
  const addMoreToPreview = async () => {
    const strip = stripRef.current
    const keep = preview && strip ? { ...preview, assets: strip.items, caption: strip.caption } : preview
    if (!keep) return
    setPreview(null)
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 10, quality: 1,
      })
      const more = res.canceled || !res.assets?.length ? [] : await prepareUploads(res.assets as any)
      setPreview({ ...keep, assets: [...keep.assets, ...more] })
    } catch { setPreview(keep) }
  }
  const activityFor = (assets: any[]) => {
    const k = kindOfFile(assets[0]?.mimeType || '', assets[0]?.fileName || assets[0]?.name)
    return k === 'VIDEO' ? 'SENDING_VIDEO' : k === 'IMAGE' ? 'SENDING_PHOTO' : 'SENDING_FILE'
  }

  const pick = React.useCallback(async (kind: AttachKind) => {
    try {
      if (kind === 'photos') {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 10, quality: 1,
        })
        if (res.canceled || !res.assets?.length) return
        const ready = await prepareUploads(res.assets as any)
        setPreview({ assets: ready, activity: res.assets[0].type === 'video' ? 'SENDING_VIDEO' : 'SENDING_PHOTO' })
        return
      }
      if (kind === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync()
        if (!perm.granted) { toast.warn('Allow camera access in Settings to take a photo.'); return }
        const res = await ImagePicker.launchCameraAsync({ quality: 1 })
        if (res.canceled || !res.assets?.length) return
        const ready = await prepareUploads(res.assets as any)
        setPreview({ assets: ready, activity: 'SENDING_PHOTO' })
        return
      }
      if (kind === 'document') {
        const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true })
        if (res.canceled || !res.assets?.length) return
        const { ok: docs, rejected } = checkAssets(res.assets, 'chat')
        rejected.forEach(v => toast.warn(`${v.asset.name || 'File'}: ${v.reason}`))
        if (!docs.length) return
        setPreview({ assets: docs, activity: 'SENDING_FILE' })
        return
      }
      if (kind === 'contact') {
        const perm = await Contacts.requestPermissionsAsync()
        if (!perm.granted) { toast.warn('Allow contacts access in Settings to share a contact.'); return }
        const picked: any = await Contacts.presentContactPickerAsync()
        if (!picked) return
        await thread.send({
          type: 'CONTACT',
          /* Same reply parity as every other payload — a contact sent as a
             reply must keep the strip. */
          replyToId: reply?.id ?? null,
          contact: {
            firstName: picked.firstName || picked.name || 'Contact',
            lastName: picked.lastName || '',
            phone: picked.phoneNumbers?.[0]?.number || '',
          },
        }).catch(handleSendError)
        setReply(null)
        setLastSentAt(Date.now())
        return
      }
      if (kind === 'location') {
        /* The full flow lives in LocationShareSheet: permission explainer → states (denied / blocked / GPS off /
           approximate / poor accuracy) → one pin or live for 15 min / 1 h / 8 h, plus place search by name.
           Others see "choosing a location…" while the sheet is open (docs/chat/BRIEF.md §13). */
        startActivity('SENDING_LOCATION')
        locationSheet.open()
        return
      }
      if (kind === 'poll') { pollSheet.open(); return }
      if (kind === 'schedule') { scheduleSheet.open(''); return }
    } catch (e) {
      toast.error(chatError(e, 'Could not attach that'))
    }
  }, [reply?.id, sendAssets, startActivity, stopActivity, thread, handleSendError, pollSheet, scheduleSheet, locationSheet])

  /* ---------------- per-message actions ---------------- */

  /* Ref mirrors keep the row handlers below IDENTITY-STABLE while still
     reading the current value at call time — the same trick the realtime
     hooks use for their event handlers. */
  const localReactionsRef = React.useRef(localReactions)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  localReactionsRef.current = localReactions
  const selectModeRef = React.useRef(selectMode)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref written during render on purpose: native/gesture callbacks and child effects that run before this component's effects must never read a stale value
  selectModeRef.current = selectMode

  const toggleReaction = React.useCallback(async (message: any, emoji: string) => {
    const already = (message.reactions || []).find((r: any) => r.emoji === emoji && r.reactedByMe)
      || localReactionsRef.current[String(message.id)] === emoji
    setLocalReactions(prev => ({ ...prev, [String(message.id)]: already ? '' : emoji }))
    try {
      /* The tapped emoji IS the one being removed — the hint lets the chip
         count fall optimistically. */
      if (already) await thread.unreact(message.id, emoji)
      else await thread.react(message.id, emoji)
    } catch (e) {
      setLocalReactions(prev => ({ ...prev, [String(message.id)]: already ? emoji : '' }))
      toast.warn(chatError(e, 'Could not react'))
    }
  }, [thread.react, thread.unreact])

  const pinSheet = useSheetState<any>()
  const runAction = React.useCallback(async (message: any, action: MessageAction) => {
    switch (action) {
      case 'reply': setReply(message); break
      case 'copy':
        /* A limited message is copied only after Show; until then there is nothing to copy. */
        if (message.limited === true) { toast.info(mt('en', 'mod.limitedReader')); break }
        await Clipboard.setStringAsync(String(message.body || ''))
        toast.ok('Copied')
        break
      case 'forward': router.push(`/chat/forward?messageId=${message.id}`); break
      case 'star':
      case 'unstar':
        await thread.toggleStar(message.id, action === 'star')
          .catch(e => toast.warn(chatError(e, 'Could not update the star')))
        break
      case 'pin':
        /* How long: 24 h / 7 d / 30 d / until unpinned. The server caps a chat at 3 pins. */
        pinSheet.open(message)
        break
      case 'unpin':
        await thread.setPinned(message.id, false)
          .catch(e => toast.warn(chatError(e, 'Could not update the pin')))
        break
      case 'edit': setEditing(message); break
      case 'deleteMe':
      case 'deleteAll':
        /* Confirmed first, like the bulk delete — one stray tap in the menu
           used to delete outright, for everyone included. */
        deleteSheet.open({ ids: [String(message.id)], scope: action === 'deleteAll' ? 'everyone' : 'me' })
        break
      case 'info': router.push(`/chat/${convId}/seen/${message.id}`); break
      case 'select': setSelectMode(true); setSelected([String(message.id)]); break
      case 'report': reportSheet.open(message); break
      default: break
    }
    /* useSheetState rebuilds its wrapper object every render; `open` is the
       stable piece, so it is the dependency. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread, router, convId, reportSheet.open, deleteSheet.open])


  const openFile = React.useCallback(async (media: any) => {
    if (!media?.url) return
    const name = media.fileName || media.name
    /* A PDF or other document is READ in the app (owner, 2026-12-27). Message file URLs may be signed and
       short-lived, so a fresh one is asked for first when the message carries its storage key. */
    if (isDocument({ url: media.url, name, mime: media.mime })) {
      let url = media.url
      if (media.storageKey) {
        try { url = assetUrl((await api.chatPlus.attachments.urlForKey(convId, media.storageKey)).url) || url } catch { /* the stored one may still be valid */ }
      }
      if (openDocument({ url, name, mime: media.mime, size: media.bytes ?? null })) return
    }
    try {
      if (!(await Sharing.isAvailableAsync())) { toast.warn('Sharing is not available on this device.'); return }
      /* shareAsync takes a FILE uri — the remote url never opens a sheet. */
      const share = async (url: string) => Sharing.shareAsync(await toLocalFile(url, media.fileName || media.name))
      try {
        await share(media.url)
      } catch (first) {
        /* Message media URLs may be signed and short-lived: when the first fetch is refused, ask for a fresh one for
           this message's file (the server re-checks that I am still a member). Without a storage key there is
           nothing to refresh. */
        if (!media.storageKey) throw first
        const fresh = await api.chatPlus.attachments.urlForKey(convId, media.storageKey)
        await share(assetUrl(fresh.url))
      }
    } catch (e) {
      const code = codeOf(e)
      if (code === 'CHAT_ATTACHMENT_DELETED') toast.warn('File deleted')
      else if (code === 'CHAT_ATTACHMENT_UNAVAILABLE') toast.warn('This file is no longer available.')
      else toast.warn('Could not open this file.')
    }
  }, [convId])

  /* ---------------- composer handlers ---------------- */

  /* All useEvent: Composer is React.memo'd, and an inline arrow per prop
     would break that memo on every render of this screen — which include
     every inbox mutation app-wide via useChat(). Stable identity, fresh
     values. */
  const onComposerSend = useEvent((body: string) => { void doSend(body) })
  const onComposerConfirmEdit = useEvent((body: string) => { void doEdit(body) })
  const onComposerSendVoice = useEvent((recording: RecordingResult) => {
    startActivity('SENDING_VOICE')
    thread.sendFiles({
      files: [{ uri: recording.uri, name: recording.name, type: recording.type }],
      durationMs: recording.durationMs,
      waveform: recording.waveform,
      voice: true,
      optimisticMedia: [{ kind: 'VOICE', url: recording.uri, durationMs: recording.durationMs, waveform: recording.waveform }],
      replyToId: reply?.id ?? null,
      viewOnce: !!recording.viewOnce,
    })
      .then(() => setLastSentAt(Date.now()))
      .catch(handleSendError)
      .finally(() => { stopActivity(); setReply(null) })
  })
  const onComposerCancelReply = useEvent(() => setReply(null))
  const onComposerCancelEdit = useEvent(() => setEditing(null))
  const onComposerTyping = useEvent((active: boolean, activity?: string) => sendTyping(convId, active, activity))
  const onComposerAttach = useEvent(() => tray.open())
  const onComposerSchedule = useEvent((body: string) => scheduleSheet.open(body))

  /* ---------------- render ---------------- */

  const blockReason = permanentBlock ?? composerBlockReason(convo)
  /* `myStatus` is ACTIVE|RESTRICTED|LEFT|REMOVED — there is NO pending value
     on the conversation (MemberStatus enum). A pending message request is its
     own resource keyed by conversationId (message-requests.md), so the banner
     reads the Requests state instead. */
  const pendingRequest = requests.some(
    (r: any) => String(r.conversationId) === convId && r.status === 'PENDING',
  )
  /* BF1 view-once: refused in message requests and in the private saved-messages chat. */
  const allowViewOnce = !pendingRequest && !convo?.isSaved && canSend(convo)
  /* The typing/presence line lives in the ThreadSubtitle leaf below — its
     stores re-render that caption, not this screen. */

  /* One handler per ACTION, shared by every row. MessageBubble's memo only
     holds if the function props it receives are the same between renders —
     per-row arrows would hand every visible bubble fresh props on every
     screen render (and this screen renders on its own thread's every frame).
     The message rides the callback's first argument instead. */
  const onBubbleLongPress = React.useCallback((m: any, layout: { y: number; height: number }) => {
    if (selectModeRef.current) return
    /* `m` is the row's stamped message, so a pinned bubble's menu already
       knows it is pinned. */
    menu.open({ message: m, y: layout.y, height: layout.height, mode: 'full' })
    /* useSheetState rebuilds its wrapper object every render; `open` is the
       stable piece, so it is the dependency. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu.open])

  /* A quick tap on a plain-text bubble: the reaction bar alone, never the
     action sheet — that split is the point of onLongPress vs onTapReact. */
  const onBubbleTapReact = React.useCallback((m: any, layout: { y: number; height: number }) => {
    if (selectModeRef.current) return
    menu.open({ message: m, y: layout.y, height: layout.height, mode: 'reactOnly' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu.open])

  const onReplyTo = React.useCallback((m: any) => setReply(m), [])

  const onQuickReact = React.useCallback((m: any) => {
    fireHaptic('light')
    /* The double-tap default is the HEART — the Instagram reflex. */
    void toggleReaction(m, '❤️')
  }, [toggleReaction])

  const onReplyPress = React.useCallback((target: string) => { void scrollToMessage(target) }, [scrollToMessage])

  /* The scroll handler runs on the JS thread every 64ms while a finger is
     down. Ref-gating the setState means it costs a comparison per event
     instead of a screen re-render — and a screen re-render here re-invokes
     renderRow for every mounted cell. */
  const atBottomRef = React.useRef(true)
  const onListScroll = React.useCallback((e: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    const next = contentOffset.y + layoutMeasurement.height >= contentSize.height - 120
    if (next === atBottomRef.current) return
    // eslint-disable-next-line react-hooks/immutability -- ref written in an event/effect callback, never during render
    atBottomRef.current = next
    setAtBottom(next)
  }, [])

  /* By reference, never a freshly-minted element: FlashList re-renders the
     header ViewHolder whenever its identity moves. */
  const listHeader = React.useMemo(() => (
    thread.loadingOlder ? <Spinner /> : thread.hasMore ? <View style={styles.topPad} /> : (
      <View style={styles.threadStart}>
        <Text variant="caption" tone="muted" align="center">
          Messages are delivered to members of this conversation.
        </Text>
      </View>
    )
  ), [thread.loadingOlder, thread.hasMore])

  const onMediaPress = React.useCallback((m: any, index: number) => {
    router.push(`/chat/${convId}/viewer?messageId=${m.id}&index=${index}`)
  }, [router, convId])

  const onToggleReaction = React.useCallback((m: any, emoji: string) => { void toggleReaction(m, emoji) }, [toggleReaction])

  const onOpenReactionDetail = React.useCallback((m: any) => {
    void thread.hydrate(m.id).catch(() => {})
  }, [thread.hydrate])

  const onRetry = React.useCallback((m: any) => {
    thread.retry(m.id).catch(handleSendError)
  }, [thread.retry, handleSendError])

  /* A bubble whose send can never succeed (the image gate's refusal) offers
     Remove instead of retry — this is that Remove. */
  const onDiscard = React.useCallback((m: any) => {
    thread.drop(m.id)
  }, [thread.drop])

  /* The contact card's two actions. Message = the same createDirect the
     share sheet uses; Save = the SYSTEM contact form, prefilled — the OS does
     the writing, so no WRITE_CONTACTS permission enters the manifest. */
  const onContactMessage = React.useCallback(async (userId: string) => {
    try {
      const convo: any = await api.chat.conversations.createDirect(userId)
      if (convo?.id) router.push(`/chat/${convo.id}`)
    } catch (e) { toast.error(errorText(e)) }
  }, [router])

  const onContactSave = React.useCallback(async (contact: any) => {
    try {
      const perm = await Contacts.requestPermissionsAsync()
      if (!perm.granted) { toast.warn('Allow contacts access in Settings to save a contact.'); return }
      await Contacts.presentFormAsync(null, {
        contactType: Contacts.ContactTypes.Person,
        name: contact?.fullName || 'Contact',
        firstName: contact?.firstName || contact?.fullName || 'Contact',
        lastName: contact?.lastName || '',
        phoneNumbers: contact?.phone ? [{ label: 'mobile', number: contact.phone }] : undefined,
      } as any)
    } catch (e) {
      /* The user backing out of the system form is not an error worth copy. */
      const msg = String((e as any)?.message || '')
      if (!/cancel/i.test(msg)) toast.error(errorText(e))
    }
  }, [])

  const onVote = React.useCallback((m: any, indexes: number[]) => {
    thread.vote(m.id, indexes).catch(e => toast.warn(chatError(e, 'Could not vote')))
  }, [thread.vote])

  const onRetractVote = React.useCallback((m: any) => {
    thread.retractVote(m.id).catch(e => toast.warn(chatError(e, 'Could not retract')))
  }, [thread.retractVote])

  /* Named polls: who voted for what (the server refuses anonymous ones with ANONYMOUS_POLL). */
  const votersSheet = useSheetState<any>()
  const onShowVoters = React.useCallback((m: any) => votersSheet.open(m), [votersSheet])

  const onClosePoll = React.useCallback((m: any) => {
    thread.closePoll(m.id).catch(e => toast.warn(chatError(e, 'Could not close the poll')))
  }, [thread.closePoll])

  const onSelectToggle = React.useCallback((m: any) => setSelected(prev => (
    prev.includes(String(m.id)) ? prev.filter(x => x !== String(m.id)) : [...prev, String(m.id)]
  )), [])

  const onAvatarPress = React.useCallback((m: any) => {
    const card = dir.userOf(m.senderId)
    if (card?.handle) router.push(`/u/${card.handle}`)
  }, [dir, router])

  /* The bubbles get SCALARS, never `convo`. That row is patched in place on
     every arriving message and every read receipt, so a `convo` in renderRow's
     dependency array meant one cosmetic frame re-rendered every visible
     bubble. These four are the whole of what a bubble reads off it, and each
     is a primitive that only moves when the bubble's own rendering changes. */
  const convoIsGroup = !!convo?.isGroup
  const peerLastReadMessageId = convo?.peerLastReadMessageId ?? null
  const peerLastDeliveredMessageId = convo?.peerLastDeliveredMessageId ?? null
  const amAdmin = isAdmin(convo)
  /* Measured once here rather than through a useWindowDimensions subscription
     inside each of the hundreds of mounted bubbles. */
  const { width: screenW } = useWindowDimensions()
  const bubbleMaxWidth = Math.min(screenW * 0.78, 520)

  /* By reference — the footer leaf owns the typing subscription. */
  const typingFooter = React.useMemo(
    () => <ThreadTypingFooter convId={convId} nameOf={dir.nameOf} isGroup={convoIsGroup} />,
    [convId, dir.nameOf, convoIsGroup],
  )

  const renderRow = React.useCallback(({ item }: { item: Row }) => {
    switch (item.type) {
      case 'day': return <DayDivider iso={item.iso} />
      case 'unread': return <UnreadDivider count={item.count} />
      case 'system': return <SystemNote message={item.message} nameOf={dir.nameOf} myId={myId} />
      case 'msg': {
        const m = item.message
        const mine = String(m.senderId) === String(myId)
        const card = dir.userOf(m.senderId)
        return (
          <MessageBubble
            message={m}
            mine={mine}
            myId={myId}
            isGroup={convoIsGroup}
            peerLastReadMessageId={peerLastReadMessageId}
            peerLastDeliveredMessageId={peerLastDeliveredMessageId}
            maxWidth={bubbleMaxWidth}
            chatSettings={chatSettings}
            skin={skin}
            runStart={item.runStart}
            runEnd={item.runEnd}
            authorName={card?.full || m.sender?.full || 'Member'}
            replyName={m.replyTo ? (String(m.replyTo.senderId) === String(myId) ? 'You' : dir.nameOf(m.replyTo.senderId) || null) : null}
            authorAvatar={card?.profileImage ?? null}
            localReaction={localReactions[String(m.id)] || null}
            highlighted={highlight === String(m.id)}
            selectMode={selectMode}
            selected={selected.includes(String(m.id))}
            onLongPress={onBubbleLongPress}
            onTapReact={onBubbleTapReact}
            onReply={onReplyTo}
            onQuickReact={onQuickReact}
            onReplyPress={onReplyPress}
            onMediaPress={onMediaPress}
            onFilePress={openFile}
            onToggleReaction={onToggleReaction}
            onOpenReactionDetail={onOpenReactionDetail}
            onRetry={onRetry}
            onDiscard={onDiscard}
            onVote={onVote}
            onRetractVote={onRetractVote}
            onClosePoll={m.poll && !m.poll.closed && (mine || amAdmin) ? onClosePoll : undefined}
            onShowVoters={m.poll && !m.poll.anonymous ? onShowVoters : undefined}
            onSelectToggle={onSelectToggle}
            onAvatarPress={onAvatarPress}
            onContactMessage={onContactMessage}
            onContactSave={onContactSave}
          />
        )
      }
      default: return null
    }
  }, [dir, myId, convoIsGroup, peerLastReadMessageId, peerLastDeliveredMessageId, bubbleMaxWidth,
    amAdmin, chatSettings, skin, localReactions, highlight, selectMode, selected,
    onBubbleLongPress, onBubbleTapReact, onReplyTo, onQuickReact, onReplyPress, onMediaPress, openFile,
    onToggleReaction, onOpenReactionDetail, onRetry, onDiscard, onVote, onRetractVote, onClosePoll, onShowVoters,
    onSelectToggle, onAvatarPress])

  /* `thread.gone` is the owner deleting the group out from
     under an open thread (`conversation.updated` / DELETED). `convo` is still
     loaded in that case — it is the conversation that stopped existing, not
     the fetch that failed — so it needs its own arm of this branch or the
     reader keeps typing into a composer whose every send is now a 404. */
  if (thread.gone || (convoError && !convo)) {
    return (
      <Screen>
        <Header back title="Conversation" />
        <ChatErrorState
          error={thread.gone ? CONVERSATION_GONE : convoError}
          title={codeOf(convoError) === 'NOT_A_MEMBER' ? 'You are not a member of this conversation.' : undefined}
          onRetry={thread.gone || isNotFound(convoError) ? undefined : loadConvo}
          back={() => router.replace('/(app)/(tabs)/chat')}
        />
      </Screen>
    )
  }

  return (
    <MessageRequestProvider value={pendingRequest}>
    <Screen>
      {selectMode ? (
        /* Selection is modal, and the header says so: the count where the
           title was, one X out — the same grammar the notification inbox
           speaks. Info has no business inside a selection. */
        <Header
          border={false}
          closeButton
          back={() => { setSelectMode(false); setSelected([]) }}
          title={`${selected.length} selected`}
        />
      ) : (
      <Header
        border={false}
        titleNode={
          <Touchable
            onPress={() => router.push(`/chat/${convId}/info`)}
            feedback="dim"
            noAutoHitSlop
            style={styles.titleRow}
          >
            <Avatar
              uri={convo?.isGroup ? convo?.avatarUrl : (dir.userOf(convo?.peer?.id)?.profileImage ?? null)}
              name={convo?.displayTitle}
              seed={convo?.isGroup ? convId : convo?.peer?.id}
              size={38}
            />
            <View style={styles.titleText}>
              <Text variant="headline" numberOfLines={1} align="ui">{convo?.displayTitle || 'Conversation'}</Text>
              <ThreadSubtitle
                convId={convId}
                isGroup={!!convo?.isGroup}
                memberCount={convo?.memberCount ?? 0}
                peerId={convo?.peer?.id ?? null}
                lastSeenVisible={chatSettings.lastSeenVisible}
                nameOf={dir.nameOf}
              />
            </View>
          </Touchable>
        }
        back={() => router.back()}
        actions={[
          { icon: 'moreVertical' as const, onPress: () => router.push(`/chat/${convId}/info`), label: 'Conversation info' },
        ]}
      />
      )}

      <PinBar
        pinned={thread.pinnedList}
        index={pinIndex}
        onCycle={(next, current) => { setPinIndex(next); void scrollToMessage(String(current.id)) }}
        onOpenList={() => router.push(`/chat/${convId}/pinned`)}
      />

      {pendingRequest ? (
        <Banner tone="warning" icon="mail" text="This person isn’t in your contacts." />
      ) : null}
      {convo?.myStatus === 'RESTRICTED' ? (
        <Banner tone="warning" icon="lock" text="You are restricted in this group — you can read but not post." />
      ) : null}
      {(convo?.disappearingSeconds || 0) > 0 ? (
        <Banner tone="neutral" icon="hourglass" text={`Disappearing messages are on for this chat.`} />
      ) : null}

      <KeyboardAvoidingView behavior="padding" style={styles.flex} keyboardVerticalOffset={0}>
        <View style={[styles.flex, { backgroundColor: skin.wallpaper }]}>
          {thread.loading && !thread.messages.length ? (
            <ThreadSkeleton />
          ) : thread.error && !thread.messages.length ? (
            <ChatErrorState
              error={thread.error}
              title="Could not load messages"
              onRetry={thread.reload}
              back={() => router.replace('/(app)/(tabs)/chat')}
            />
          ) : (
            <FlashList
              ref={listRef}
              data={rows}
              keyExtractor={keyExtractor}
              getItemType={getItemType}
              renderItem={renderRow}
              /* v2's own bottom-anchoring: no `inverted`, so the day dividers,
                 the unread rule and the typing row all read the right way up. */
              maintainVisibleContentPosition={{
                startRenderingFromBottom: true,
                autoscrollToBottomThreshold: 0.2,
              }}
              onStartReached={() => { if (thread.hasMore) void thread.loadOlder() }}
              onStartReachedThreshold={0.4}
              onScroll={onListScroll}
              scrollEventThrottle={64}
              /* The platform default is 250px — under one screenful, so a fast
                 fling past a run of media messages outruns the render stack.
                 600 prepares roughly two screens of bubbles; higher would
                 decode more images up front than the reader ever sees. */
              drawDistance={600}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.listContent}
              ListHeaderComponent={listHeader}
              ListFooterComponent={typingFooter}
              /* An empty thread is a real state, not an absence — a new group,
                 or a chat the reader just cleared. It was drawn only for DMs;
                 a group fell through to `null` and the reader got a blank
                 rectangle above a live composer, which reads as a failed load.
                 Both arms now name the thread and say what to do next; the
                 group's art is its own avatar rather than a peer's face. */
              ListEmptyComponent={
                <View style={styles.emptyThread}>
                  <Avatar
                    uri={convo?.isGroup
                      ? (convo?.avatarUrl ?? null)
                      : (dir.userOf(convo?.peer?.id)?.profileImage ?? null)}
                    name={convo?.displayTitle}
                    seed={convo?.isGroup ? convo?.id : convo?.peer?.id}
                    size={96}
                  />
                  <Text variant="title3" align="center" style={{ marginTop: space.md }}>{convo?.displayTitle}</Text>
                  <Text variant="callout" tone="muted" align="center">
                    {convo?.isGroup ? 'No messages yet — start the conversation.'
                      : 'Say salam 👋'}
                  </Text>
                </View>
              }
            />
          )}

          {jumping ? (
            <View style={[styles.jumpOverlay, { backgroundColor: c.scrim }]}>
              <Spinner label="Finding that message…" />
            </View>
          ) : null}

          {showUnreadJump ? (
            <Touchable
              onPress={() => { void scrollToMessage(String(unreadJump!.after)); setUnreadJump(u => (u ? { ...u, after: null } : u)) }}
              feedback="scale"
              accessibilityLabel={`Jump to the first of ${unreadJump!.count} unread messages`}
              style={[styles.mentionChip, styles.unreadChip, { backgroundColor: c.surface, borderColor: c.accent }]}
            >
              <Icon name="up" size={16} color={c.accentText} />
              <Text variant="micro" weight="700" color={c.accentText}>{unreadJump!.count > 99 ? '99+' : unreadJump!.count}</Text>
            </Touchable>
          ) : null}

          {groupCounters && groupCounters.mentions > 0 && groupCounters.firstMentionMessageId != null ? (
            <Touchable
              onPress={() => { void scrollToMessage(String(groupCounters.firstMentionMessageId)); setCounters(c0 => (c0 ? { ...c0, mentions: 0 } : c0)) }}
              feedback="scale"
              accessibilityLabel={`Jump to your mention${groupCounters.mentions > 1 ? `s (${groupCounters.mentions})` : ''}`}
              style={[styles.mentionChip, { backgroundColor: c.accent, borderColor: c.accent }]}
            >
              <Icon name="at" size={16} color={c.textOnAccent} />
              <Text variant="micro" weight="700" color={c.textOnAccent}>{groupCounters.mentions}</Text>
            </Touchable>
          ) : null}

          {!atBottom ? (
            <Touchable
              onPress={() => listRef.current?.scrollToEnd({ animated: true })}
              feedback="scale"
              accessibilityLabel="Scroll to latest"
              /* Separation is a drawn rule, not a shadow (DESIGN.md §8.2):
                 the 1px borderStrong stele is what lifts it off the
                 wallpaper. The circle stays — it is an icon-only button. */
              style={[styles.scrollDown, { backgroundColor: c.surfaceRaised, borderColor: c.borderStrong }]}
            >
              <Icon name="down" size={20} color={c.textSecondary} />
            </Touchable>
          ) : null}
        </View>

        {selectMode ? (
          /* Three tab-bar-sized targets, each a full flex column — nobody
             should have to hit a 20px glyph to act on a selection. The count
             and the way out live in the header now. The dock inset keeps
             Delete off the gesture pill: Android is edge-to-edge (§8). */
          <View
            style={[
              styles.selectBar,
              { backgroundColor: c.surface, borderTopColor: c.separator, paddingBottom: dock },
            ]}
          >
            <Touchable
              onPress={async () => {
                const bodies = thread.messages
                  .filter(m => selected.includes(String(m.id)) && m.body && m.limited !== true)
                  .map(m => m.body)
                await Clipboard.setStringAsync(bodies.join('\n'))
                toast.ok('Copied')
              }}
              feedback="dim"
              disabled={!thread.messages.some(m => selected.includes(String(m.id)) && m.body && m.limited !== true)}
              accessibilityLabel="Copy selected messages"
              style={styles.selectAction}
            >
              <Icon name="copy" size={22} color={c.accentInk} />
              <Text variant="caption" caps={false} weight="600" color={c.accentInk}>Copy</Text>
            </Touchable>
            <Touchable
              onPress={() => { if (selected.length) router.push(`/chat/forward?messageIds=${selected.join(',')}`) }}
              feedback="dim"
              disabled={!selected.length}
              accessibilityLabel="Forward selected messages"
              style={styles.selectAction}
            >
              <Icon name="forwardMsg" size={22} color={c.accentInk} />
              <Text variant="caption" caps={false} weight="600" color={c.accentInk}>Forward</Text>
            </Touchable>
            <Touchable
              onPress={() => deleteSheet.open({ ids: selected, scope: 'me' })}
              feedback="dim"
              disabled={!selected.length}
              accessibilityLabel="Delete selected messages"
              style={styles.selectAction}
            >
              <Icon name="trash" size={22} color={c.danger} />
              <Text variant="caption" caps={false} weight="600" color={c.danger}>Delete</Text>
            </Touchable>
          </View>
        ) : (
          <>
          {upProgress != null && (
            <View style={[styles.upRow, { borderTopColor: c.separator, backgroundColor: c.surface }]}>
              <View style={[styles.upTrack, { backgroundColor: c.surfaceSunken }]}>
                <View style={[styles.upFill, { backgroundColor: c.accent, width: `${Math.round(upProgress * 100)}%` }]} />
              </View>
              <Text variant="caption" caps={false} color={c.textMuted}>{Math.round(upProgress * 100)}%</Text>
              <Touchable onPress={() => upAbort.current?.abort()} feedback="dim" accessibilityLabel="Cancel upload" hitSlop={8}>
                <Icon name="close" size={18} color={c.textMuted} />
              </Touchable>
            </View>
          )}
          {attachDraft && !preview ? (
            <View style={[styles.upRow, { borderTopColor: c.separator, backgroundColor: c.surface }]}>
              <Icon name="attachment" size={16} color={c.accentInk} />
              <Text variant="caption" caps={false} color={c.textSecondary} style={{ flex: 1 }} numberOfLines={1}>
                {attachDraft.assets.length === 1 ? '1 attachment not sent' : `${attachDraft.assets.length} attachments not sent`}
              </Text>
              <Touchable onPress={resumeAttachDraft} feedback="dim" accessibilityRole="button" accessibilityLabel="Review the attachments you did not send" hitSlop={8}>
                <Text variant="caption" caps={false} weight="600" color={c.accentInk}>Review</Text>
              </Touchable>
              <Touchable onPress={discardAttachDraft} feedback="dim" accessibilityRole="button" accessibilityLabel="Discard the attachments you did not send" hitSlop={8}>
                <Text variant="caption" caps={false} weight="600" color={c.danger}>Discard</Text>
              </Touchable>
            </View>
          ) : null}
          <Composer
            disabledReason={blockReason}
            reply={reply}
            editing={editing}
            initialBody={draft}
            cooldown={cooldown}
            slowModeSeconds={slowModeFor(convo)}
            lastSentAt={lastSentAt}
            enterToSend={skin.enterToSend}
            notice={notice}
            onSend={onComposerSend}
            onConfirmEdit={onComposerConfirmEdit}
            onSendVoice={onComposerSendVoice}
            onCancelReply={onComposerCancelReply}
            onCancelEdit={onComposerCancelEdit}
            onDraftChange={onDraftChange}
            onTyping={onComposerTyping}
            onAttach={onComposerAttach}
            onSchedule={onComposerSchedule}
            conversationId={convId}
            mentionCandidates={mentionCandidates}
            canMentionEveryone={isAdmin(convo)}
            voiceDisabled={perms ? perms.sendMedia === false : false}
            allowViewOnce={allowViewOnce}
          />
          </>
        )}
      </KeyboardAvoidingView>

      <MessageMenu
        visible={menu.visible}
        onClose={menu.close}
        message={menu.payload?.message}
        convo={convo}
        myId={myId}
        anchorY={menu.payload?.y ?? 0}
        anchorHeight={menu.payload?.height ?? 0}
        mode={menu.payload?.mode ?? 'full'}
        onReact={emoji => { if (menu.payload) void toggleReaction(menu.payload.message, emoji) }}
        onMoreReactions={() => { if (menu.payload) setReactPicker(menu.payload.message) }}
        onAction={action => { if (menu.payload) void runAction(menu.payload.message, action) }}
      />
      <EmojiSheet
        visible={!!reactPicker}
        title="React"
        closeOnPick
        onClose={() => setReactPicker(null)}
        onPick={emoji => { const m = reactPicker; if (m) void toggleReaction(m, emoji) }}
      />

      {/* Chat v2 report: reason + details + an explicit, default-OFF choice to share nearby messages with the reviewer. */}
      <ReportSheet
        visible={reportSheet.visible}
        onClose={reportSheet.close}
        subject={reportSheet.payload ? { kind: 'MESSAGE', conversationId: convId, messageId: String(reportSheet.payload.id) } : null}
      />

      <AttachTray
        visible={tray.visible}
        onClose={tray.close}
        onPick={kind => { void pick(kind) }}
        allowSchedule={canSend(convo)}
        canMedia={perms ? perms.sendMedia !== false : true}
        canPoll={perms ? perms.createPolls !== false : true}
      />

      <AttachPreviewSheet
        visible={!!preview}
        assets={preview?.assets ?? []}
        initialCaption={preview?.caption ?? ''}
        onDraftChange={(items, caption) => {
          stripRef.current = { items, caption }
          saveAttachmentDraft(convId, items, caption, preview?.activity ?? activityFor(items))
        }}
        onClose={() => { setPreview(null); setAttachDraft(peekAttachmentDraft(convId)) }}
        onAddMore={() => { void addMoreToPreview() }}
        allowViewOnce={allowViewOnce}
        onSend={(assets, caption, opts) => {
          const activity = preview?.activity ?? activityFor(assets)
          clearAttachmentDraft(convId)
          setAttachDraft(null)
          setPreview(null)
          void sendAssets(assets, activity, caption, opts?.viewOnce)
        }}
      />

      <LocationShareSheet
        visible={locationSheet.visible}
        onClose={() => { stopActivity(); locationSheet.close() }}
        conversationId={convId}
        audience={convo?.displayTitle || 'This chat'}
        memberCount={convo?.memberCount ?? 2}
        isGroup={!!convo?.isGroup}
        isRequest={pendingRequest}
        isSaved={!!convo?.isSaved}
        onSendStatic={async loc => {
          await thread.send({
            type: 'LOCATION',
            body: loc.caption,
            replyToId: reply?.id ?? null,
            location: {
              latitude: loc.latitude, longitude: loc.longitude, name: loc.name || '', address: loc.address || '', live: false,
              accuracyMeters: loc.accuracyMeters ?? undefined, approximate: loc.approximate || undefined, mocked: loc.mocked || undefined,
            },
          } as any)
          setReply(null)
          setLastSentAt(Date.now())
        }}
      />

      <ActionSheet
        visible={pinSheet.visible}
        onClose={pinSheet.close}
        title="Pin for…"
        subtitle="You can pin up to 3 messages."
        actions={[
          { label: '24 hours', icon: 'pin', hours: 24 },
          { label: '7 days', icon: 'pin', hours: 168 },
          { label: '30 days', icon: 'pin', hours: 720 },
          { label: 'Until I unpin', icon: 'pin', hours: 0 },
        ].map(o => ({
          label: o.label,
          icon: o.icon as 'pin',
          onPress: () => {
            const m = pinSheet.payload
            if (m) void thread.setPinned(m.id, true, o.hours || undefined).catch(e => toast.warn(chatError(e, 'Could not pin that message')))
          },
        }))}
      />

      <PollVotersSheet
        visible={votersSheet.visible}
        onClose={votersSheet.close}
        messageId={votersSheet.payload ? String(votersSheet.payload.id) : null}
        options={votersSheet.payload?.poll?.options ?? []}
      />

      <PollComposer
        visible={pollSheet.visible}
        onClose={pollSheet.close}
        onSubmit={(poll: DraftPoll) => {
          thread.send({ type: 'POLL', poll }).catch(handleSendError)
        }}
      />

      <ScheduleSheet
        visible={scheduleSheet.visible}
        onClose={scheduleSheet.close}
        body={scheduleSheet.payload ?? ''}
        convId={convId}
        replyToId={reply?.id ?? null}
      />

      <ConfirmSheet
        visible={deleteSheet.visible}
        onClose={deleteSheet.close}
        title={deleteSheet.payload?.scope === 'everyone'
          ? tr('chatui.action.deleteConfirm')
          : tp(tr as never, 'chatui.deleteSheet.title', deleteSheet.payload?.ids.length ?? 1, i18n.language)}
        message={deleteSheet.payload?.scope === 'everyone'
          ? tr('chatui.deleteSheet.forEveryone')
          : tp(tr as never, 'chatui.deleteSheet.forMe', deleteSheet.payload?.ids.length ?? 1, i18n.language)}
        confirmLabel={deleteSheet.payload?.scope === 'everyone' ? tr('chatui.action.deleteForEveryone') : tr('chatui.action.deleteForMe')}
        destructive
        onConfirm={() => {
          const ids = deleteSheet.payload?.ids ?? []
          const scope = deleteSheet.payload?.scope ?? 'me'
          deleteSheet.close()
          setSelectMode(false)
          setSelected([])
          /* Optimistic in useThread; a refusal puts the message back and says why. */
          for (const mid of ids) {
            thread.remove(mid, scope).catch(e => toast.error(chatError(e, ids.length > 1 ? 'Could not delete' : 'Could not delete this message')))
          }
        }}
      />
    </Screen>
    </MessageRequestProvider>
  )
}

/* ---------------------------------------------------------
   Small local pieces.
   --------------------------------------------------------- */

/** LocationDto.address is ONE line and the server round-trips it verbatim, so
 *  it is composed here. `formattedAddress` is Android-only; everywhere else the
 *  parts are assembled, and which of them the geocoder fills varies by country,
 *  which is why every piece is optional. */

function Banner({ tone, icon, text }: { tone: 'warning' | 'neutral'; icon: any; text: string }) {
  const t = useTheme()
  const c = t.colors
  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: tone === 'warning' ? c.warningSoft : c.surfaceSunken, borderBottomColor: c.separator },
      ]}
    >
      <Icon name={icon} size={14} color={tone === 'warning' ? c.warningText : c.textMuted} />
      <Text variant="caption" tone={tone === 'warning' ? 'warning' : 'muted'} align="ui" style={styles.flex}>{text}</Text>
    </View>
  )
}

/** Send-later. The picker writes an ISO instant; the server re-checks
 *  permission when it fires, so a queued message can still fail later. */
function ScheduleSheet({
  visible, onClose, body, convId, replyToId,
}: { visible: boolean; onClose: () => void; body: string; convId: string; replyToId: string | null }) {
  const [text, setText] = React.useState(body)
  const [minutes, setMinutes] = React.useState(60)
  /* A chosen instant (date-time picker) wins over the presets until a preset is tapped again. */
  const [custom, setCustom] = React.useState<Date | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the editor to the message being edited each time the sheet opens
  React.useEffect(() => { setText(body); setError(null); setCustom(null) }, [body, visible])

  // eslint-disable-next-line react-hooks/purity -- display-only clock read: the scheduled-time label is meant to follow the current time on each render
  const when = custom ?? new Date(Date.now() + minutes * 60_000)

  const submit = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      await api.chat.scheduled.create(convId, {
        scheduledAt: when.toISOString(),
        clientNonce: api.chat.newNonce(),
        type: 'TEXT',
        body: text.trim(),
        replyToId: replyToId ?? undefined,
      } as any)
      toast.ok('Message scheduled')
      onClose()
    } catch (e) {
      setError(chatError(e, 'Could not schedule this message'))
    } finally { setBusy(false) }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Schedule message" maxHeightRatio={0.7}>
      <View style={styles.scheduleBody}>
        <Field label="Message" value={text} onChangeText={setText} multiline minHeight={80} />
        <View style={styles.scheduleChips}>
          {[30, 60, 180, 1440].map(m => (
            <Button
              key={m}
              label={m < 60 ? `${m} min` : m < 1440 ? `${m / 60} h` : 'Tomorrow'}
              onPress={() => { setMinutes(m); setCustom(null) }}
              variant={!custom && minutes === m ? 'primary' : 'secondary'}
              size="sm"
            />
          ))}
        </View>
        <DateTimeField
          label="Or pick a time"
          value={when}
          onChange={setCustom}
          // eslint-disable-next-line react-hooks/purity -- the earliest allowed time is "a minute from now" at render
          minimumDate={new Date(Date.now() + 60_000)}
          // eslint-disable-next-line react-hooks/purity -- the server's horizon (365 days, 400 SCHEDULED_TOO_FAR) from now
          maximumDate={new Date(Date.now() + 365 * 86_400_000)}
        />
        <Text variant="footnote" tone="muted" align="ui">
          Sends {whenLabel(when)}.
          Permission is checked again at send time.
        </Text>
        {error ? <Text variant="footnote" tone="danger" align="ui">{error}</Text> : null}
        <Button label="Schedule" onPress={submit} loading={busy} disabled={!text.trim() || busy} size="lg" block />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  /* Sits above the scroll-to-latest button: the unread-mention jump. Blue plate, white ink — never yellow. */
  mentionChip: {
    position: 'absolute', end: space.md, bottom: 64, height: 36, minWidth: 36, paddingHorizontal: space.sm, 
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1,
  },
  /* Sits above the mention chip so both can show at once. */
  unreadChip: { bottom: 108 },
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm2 },
  titleText: { flex: 1 },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.md2, paddingVertical: space.sm2, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  listContent: { paddingVertical: space.sm },
  topPad: { height: 12 },
  threadStart: { paddingHorizontal: space.xxxl, paddingVertical: space.lg2 },
  emptyThread: { alignItems: 'center', paddingVertical: space.giant, gap: space.xxs },
  scrollDown: {
    position: 'absolute', end: 14, bottom: 14,
    width: 40, height: 40, borderRadius: 20, borderWidth: rule.course,
    alignItems: 'center', justifyContent: 'center',
  },
  jumpOverlay: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' },
  /* No fixed height: the 58pt action columns set it, and the dock inset
     pads below them at the call site. */
  selectBar: {
    flexDirection: 'row', alignItems: 'stretch',
    paddingHorizontal: space.sm, paddingTop: space.xxs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  selectAction: {
    flex: 1, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: space.xs,
    paddingVertical: space.sm,
  },
  scheduleBody: { padding: space.xl, paddingTop: space.md, gap: space.md2 },
  scheduleChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  upRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm2,
    paddingHorizontal: space.md2, paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  upTrack: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },
  upFill: { height: '100%', borderRadius: 2 },
})
