/* =========================================================
   Chat service — /api/v1 messaging (conversations, messages,
   members, requests, presence + the single per-user SSE stream)
   ---------------------------------------------------------
   Two storage engines sit behind this one module, and they page
   differently — the shapes below are NOT interchangeable:
     - conversations / members / requests → Postgres, Spring `Page`
       (page/size) → normalised to { items, total, hasMore, page }
     - messages → Cassandra, CURSOR paging (limit clamped 1..100)
       → { items, nextCursor, hasMore }, newest → older

   Wire ids: conversations/users are UUIDs; `messageId` is a 64-bit
   Snowflake — an 18-digit long that does NOT fit in a JS number
   (355456387759665152 comes back out of a double as …150, and the
   backend 404s that). So message ids stay EXACT DECIMAL STRINGS:
   http.js quotes them at parse time, `mid()` normalises them, and
   ordering/dedupe/gap-sync go through cmpId/maxId/gteId (./ids.js).
   Never `-`, `>=` or Math.max on a message id.

   Counters (unread, reaction counts) are deliberately ABSENT from
   SSE payloads — consumers apply +1/-1 deltas locally, exactly like
   the posts/research realtime model in realtime.js.
   ========================================================= */
import { http, parseJson, saveBlob, refreshSession } from '@/shared/api/http.js'
import { mockEnabled } from '@/shared/api/mockFlag.js'
import { API_BASE, assetUrl } from '@/shared/api/config.js'
import { authorFrom, handleOf, timeAgo } from '@/shared/api/adapters.js'
import { mid } from '@/shared/api/ids.js'
/* RN: the only change in this file — RN has no global EventSource.
   The shim in ../platform/sse.js keeps the exact browser surface
   (addEventListener / onmessage / onerror / readyState / close), so every
   call site below is untouched. */
import { EventSource } from '@/shared/realtime/sse.js'
/* Streams authenticate with the Authorization header — the access token never rides the URL (docs/NET_SECURITY.md, check 1). */
import { streamAuth } from '@/shared/net/guard.ts'
import { decodeWaveform } from '../lib/waveform'
import { reconnectDelay } from '@nibras/chat-core'
import { onNetworkRegained } from '@/shared/platform/network.js'

/* ---------- small shared helpers ---------- */

/** Spring `Page` → the list shape the rest of the app uses (same as users.js). */
const pageOf = (res, map) => ({
  items: (res?.content || res || []).map(map),
  total: res?.totalElements ?? null,
  hasMore: res ? !res.last : false,
  page: res?.number ?? 0,
})

/* Message ids are Snowflakes — 18-digit longs that do NOT fit in a JS number.
   `mid()` (./ids.js) keeps them as their exact decimal string; ordering and
   high-water comparisons go through cmpId/maxId/gteId, never `-`/`>=`. */

/** The backend clamps message page size to 1..100 — clamp here too so a caller
 *  typo becomes a sane request instead of a 400. */
const clampLimit = (n, dflt = 40) => Math.min(100, Math.max(1, Number(n) || dflt))

/* =========================================================
   Adapters — DTO → view shape. Every adapter attaches a resolved
   `_author`-style object so <Avatar>/<Verify> render unchanged.
   ========================================================= */

/* The new attachment pipeline sends the waveform as base64 of 64 peak bytes; the in-app recorder's own
   notes and older web clients send base-36 characters or a comma list. Everything downstream
   (parseWaveform in VoiceTransport) reads the comma form, so the new one is converted HERE — once. */
function waveformFrom(raw) {
  if (!raw) return null
  const bars = decodeWaveform(raw, 64)
  if (!bars) return raw                       // unknown shape: pass through untouched, parseWaveform decides
  return bars.map(v => Math.round(v * 255)).join(',')
}

/** MessageMedia → view media. Backend media URLs are RELATIVE → assetUrl them
 *  or <img>/<video>/<audio> would resolve them against the frontend origin. */
function mediaFrom(m) {
  /* The multipart classifier NOW labels audio/* uploads VOICE (messages.md
     §2.2) — but the AUDIO→VOICE and FILE-with-audio-mime→VOICE rescues stay:
     every row stored before that change (and any deploy still running the old
     classifier) carries AUDIO, or FILE for a container the old classifier did
     not recognise (m4a from Safari/newer Chrome, ogg from Firefox). Normalised
     here so every surface (player, reply strip, starred, pinned label) treats
     audio as playable with one rule: a scrubber and a speed control beat a
     bare download for ANY audio. */
  const audioMime = /^audio\//i.test(m?.mime || '')
  /* Belt for rows the mime rule cannot reach: uploads from the broken
     mp4-first recorder window (and any server that stored no mime) are only
     recognisable by name. Bare audio extensions are unambiguous; `.webm` is
     both a video and an audio container, so it only counts when it wears the
     recorder's own `voice-<ts>` prefix. */
  const audioName = /\.(m4a|mp3|ogg|oga|opus|aac|wav|weba)$/i.test(m?.fileName || '')
    || /^voice-\d+\.webm$/i.test(m?.fileName || '')
  return {
    kind: (m?.kind === 'AUDIO' || (m?.kind === 'FILE' && (audioMime || audioName)))
      ? 'VOICE' : (m?.kind || 'FILE'),   // IMAGE | VIDEO | VOICE | FILE
    storageKey: m?.storageKey || null,
    url: assetUrl(m?.url || null),
    thumbnailKey: m?.thumbnailKey || null,
    thumbnailUrl: assetUrl(m?.thumbnailUrl || null),
    mime: m?.mime || '',
    bytes: m?.bytes ?? 0,
    width: m?.width ?? null,
    height: m?.height ?? null,
    durationMs: m?.durationMs ?? null,
    waveform: waveformFrom(m?.waveform),        // VOICE: sampled amplitudes for the scrubber
    fileName: m?.fileName || '',
    altText: m?.altText || '',
    /* BF1 (CHAT_MEDIA_LOCATION.md §15.1) — all optional, null on legacy refs and in realtime frames.
       `attachmentId` drives the voice "heard" receipt, the signed-URL refresh and the view-once open;
       `state` DELETED / BLOCKED means the bytes are gone (url/storageKey arrive null). */
    attachmentId: m?.attachmentId || null,
    state: m?.state || null,
    viewOnce: !!m?.viewOnce,
    viewOnceStatus: m?.viewOnceStatus || null,   // recipient AVAILABLE | OPENED | EXPIRED · sender SENT | OPENED
    /* BF3 (CHAT_MEDIA_LOCATION.md §16) — optimized chat photo, image pipeline ACTIVE only: presigned private `opt*`
       URLs + placeholders. Never on view-once / DELETED / BLOCKED refs (dropped here too, defensively). */
    variants: chatVariantsFrom(m),
    thumbhash: hidesHints(m) ? null : (m?.thumbhash || null),
    dominantColor: hidesHints(m) ? null : (m?.dominantColor || null),
  }
}

function hidesHints(m) { return !!m?.viewOnce || m?.state === 'DELETED' || m?.state === 'BLOCKED' }

/** Presigned variant map of a chat photo; null when absent (legacy / SHADOW / OFF) or not allowed. */
function chatVariantsFrom(m) {
  const raw = m?.variants
  if (!raw || hidesHints(m)) return null
  const out = {}
  for (const k of Object.keys(raw)) if (raw[k]) out[k] = assetUrl(raw[k])
  return Object.keys(out).length ? out : null
}

/** PollResponse → view poll (the in-POST poll; story A/B polls are separate).
 *  Quiz `correctOptionIndex`/`explanation` are withheld by the server until the
 *  viewer votes or the poll closes, so `null` there means "not yet revealed",
 *  never "no correct answer" — `revealed` says which it is. */
export function pollFrom(dto) {
  if (!dto) return null
  const options = (dto.options || []).map((o, i) => ({
    index: o?.index ?? i,
    text: o?.text || '',
    voterCount: o?.voterCount ?? 0,
  }))
  const total = dto.totalVoters ?? 0
  const myVotes = (dto.myVotes || []).map(Number)
  return {
    question: dto.question || '',
    options: options.map(o => ({
      ...o,
      // Share of voters, not of votes — with multi-answer polls those differ.
      pct: total > 0 ? Math.round((o.voterCount / total) * 100) : 0,
      mine: myVotes.includes(o.index),
    })),
    allowsMultipleAnswers: !!dto.allowsMultipleAnswers,
    anonymous: dto.anonymous !== false,
    quiz: !!dto.quiz,
    correctOptionIndex: dto.correctOptionIndex ?? null,
    explanation: dto.explanation || '',
    closed: !!dto.closed,
    /* Poll deadline (ISO). The server pushes nothing when it passes — compare locally; once past, `closed` is true on the next read. */
    closesAt: dto.closesAt || null,
    totalVoters: total,
    myVotes,
    voted: myVotes.length > 0,
    revealed: !!dto.closed || myVotes.length > 0,
  }
}

/** LocationDto — round-tripped verbatim by the server. */
function locationFrom(l) {
  if (!l) return null
  return {
    latitude: l.latitude, longitude: l.longitude,
    name: l.name || '', address: l.address || '',
    live: !!l.live, livePeriodSeconds: l.livePeriodSeconds ?? null,
    /* CH1 additions — all optional on the wire. A LIVE message carries NO coordinates: only the session
       handle and the end time; the position itself is fetched from the live-location API. */
    accuracyMeters: l.accuracyMeters ?? null,
    approximate: !!l.approximate,
    unverified: !!l.unverified,
    sessionId: l.sessionId || null,
    endsAt: l.endsAt || null,
  }
}

/** ContactDto — `userId` is set when the contact is a platform user. */
function contactFrom(c) {
  if (!c) return null
  const fullName = [c.firstName, c.lastName].filter(Boolean).join(' ').trim()
  return {
    phone: c.phone || '', firstName: c.firstName || '', lastName: c.lastName || '',
    userId: c.userId || null,
    fullName: fullName || c.phone || 'Contact',
  }
}

/** MessageResponse → view message. */
export function msgFrom(dto) {
  if (!dto) return null
  /* MessageQueryService hydrates senders through `findActiveByIdIn`, so BOTH
     name fields come back null for an account that has been deleted — the id
     is the only thing left of them. Nothing else in this DTO produces that
     shape, so it is a conclusive signal rather than a guess, and without it
     the bubble reads "Member" and offers a tap to a profile that 404s. */
  const sender = authorFrom({
    id: dto.senderId,
    username: dto.senderUsername,
    fullName: dto.senderFullName,
    deleted: !!dto.senderId && !dto.senderUsername && !dto.senderFullName,
  })
  const type = dto.type || 'TEXT'
  return {
    id: mid(dto.messageId),
    /* Per-conversation number (docs/chat/BRIEF.md §15): null for messages older than numbering and for one still
       held by moderation. Small enough for a JS number. Catch-up uses it; display order stays by id. */
    seq: typeof dto.seq === 'number' && Number.isSafeInteger(dto.seq) && dto.seq > 0 ? dto.seq : null,
    conversationId: dto.conversationId || null,
    senderId: dto.senderId || null,
    sender,
    type,
    body: dto.body || '',
    media: (dto.media || []).map(mediaFrom),
    replyToId: mid(dto.replyToId),
    replyTo: dto.replyTo
      ? {
          messageId: mid(dto.replyTo.messageId),
          senderId: dto.replyTo.senderId || null,
          type: dto.replyTo.type || 'TEXT',
          snippet: dto.replyTo.snippet || '',
          deleted: !!dto.replyTo.deleted,
          ...(dto.replyTo.limited === true ? { limited: true } : {}),   // a quote of a limited message shows no words
        }
      : null,
    forwardedFrom: dto.forwardedFrom || null,
    mentions: dto.mentions || [],
    reactions: (dto.reactions || []).map(r => ({
      emoji: r?.emoji || '',
      count: r?.count ?? 0,
      reactedByMe: !!r?.reactedByMe,
    })),
    editedAt: dto.editedAt || null,
    /* The flag the bubble's screen-reader label reads ("…, edited"); the wire
       carries only the timestamp. */
    edited: !!dto.editedAt,
    deleted: !!dto.deleted,
    /* Who tombstoned it, when the server says so. The REST page does not
       carry it today (the field is read opportunistically under three
       plausible names), so the bubble's copy has to stay impersonal when it
       is null rather than assuming the sender removed their own message —
       in a group an admin very often did. The live `message.deleted` frame
       DOES carry an actor, and useThread stamps it from there. */
    deletedBy: dto.deletedBy || dto.deletedByUserId || dto.deletedByUser?.userId || null,
    // Per-VIEWER bookmark: the same row is `true` for me and `false` for
    // everyone else. Computed server-side at read time via a bulk lookup.
    starred: !!dto.starred,
    systemEvent: dto.systemEvent || null,
    /* SYSTEM rows only: {"k":"chat.group.member_added","p":{...}} — rendered against the per-language catalog. */
    systemParams: dto.systemParams || null,
    createdAt: dto.createdAt || null,
    /* REMOVED_BY_ADMIN rides on a TOMBSTONE of a member's message (so the bubble can say who removed it) — it is
       not a centred system row. */
    isSystem: type === 'SYSTEM' || (!!dto.systemEvent && dto.systemEvent !== 'REMOVED_BY_ADMIN'),
    time: timeAgo(dto.createdAt),               // convenience label; bubbles may format their own
    /* Text moderation v2 (docs/moderation/DESIGN.md 3): `limited` = the recipient sees a placeholder with Show;
       `hint: 'mod.nudgeSent'` = the sender gets one quiet line under their own message. Only ever copied when set. */
    ...(dto.limited === true ? { limited: true } : {}),
    ...(typeof dto.hint === 'string' && dto.hint ? { hint: dto.hint } : {}),

    /* ---- typed payloads (present only for their own `type`) ---- */
    poll: pollFrom(dto.poll),
    location: locationFrom(dto.location),
    contact: contactFrom(dto.contact),
  }
}

/** ConversationResponse → view conversation. */
export function convoFrom(dto) {
  if (!dto) return null
  const type = dto.type || 'DIRECT'
  const isGroup = type === 'GROUP'
  /* BF1 §15.4: the owner's private "Saved messages" self-chat — one member, never a request, title from `type`. */
  const isSaved = type === 'SAVED'
  // DMs render as a person (avatar + verify); groups render as a title + group art.
  /* A DIRECT thread with NO peer at all is the inbox's way of saying the other
     account is gone. The two producers of a ConversationResponse resolve the
     peer differently (ConversationService): the single GET uses `findById`,
     unfiltered, so it hands back the row the purge anonymized — which
     `authorFrom` recognises by its `deleted_user_<hash>` username — while the
     inbox list uses `findActiveByIdIn` and `ChatMapper.toParticipant` returns
     null for a user it did not find. Same fact, two shapes. Without this the
     rail titled the row "Conversation", which names nothing and reads as a
     bug. A DM always has two members, so there is no other way to get here. */
  const peer = dto.peer
    ? authorFrom({ id: dto.peer.userId, username: dto.peer.username, fullName: dto.peer.fullName })
    : (type === 'DIRECT' ? authorFrom({ deleted: true }) : null)
  const mutedUntil = dto.mutedUntil || null
  const at = dto.lastMessageAt || dto.createdAt || null
  const markedUnread = !!dto.markedUnread
  return {
    id: dto.id,
    type,
    isGroup,
    title: dto.title || '',
    description: dto.description || '',
    avatarUrl: assetUrl(dto.avatarUrl || null),
    avatarKey: dto.avatarKey || null,
    ownerId: dto.ownerId || null,
    memberCount: dto.memberCount ?? (isGroup ? 0 : 2),
    lastMessageId: mid(dto.lastMessageId),
    lastMessageAt: dto.lastMessageAt || null,
    lastMessagePreview: dto.lastMessagePreview || '',
    /* Migration 035 (additive): the newest message is shown even when it was deleted. Older servers omit these, and
       the row then behaves as before (no "You:" after a reload, the deleted placeholder as plain text). */
    lastMessageSenderId: dto.lastMessageSenderId || null,
    lastMessageDeleted: !!dto.lastMessageDeleted,
    lastMessageDeletedForMe: !!dto.lastMessageDeletedForMe,
    settings: dto.groupSettings || null,
    // 0 = off. Anything above is the per-message Cassandra TTL applied to
    // messages sent AFTER the timer was set (existing rows are untouched).
    disappearingSeconds: dto.disappearingSeconds ?? 0,
    /* Slow mode throttles NON-ADMIN members to one message per window; the
       owner and admins are exempt, so this number alone never tells the
       composer whether to count down — pair it with `myRole`. 0 = off. */
    slowModeSeconds: dto.groupSettings?.slowModeSeconds ?? 0,
    myRole: dto.myRole || 'MEMBER',
    myStatus: dto.myStatus || 'ACTIVE',
    lastReadMessageId: mid(dto.lastReadMessageId),
    lastDeliveredMessageId: mid(dto.lastDeliveredMessageId),
    unreadCount: dto.unreadCount ?? 0,
    // `markedUnread` forces the dot on even with a zero count (POST …/unread).
    hasUnread: dto.hasUnread ?? ((dto.unreadCount ?? 0) > 0 || markedUnread),
    markedUnread,
    /* The peer's own markers, so re-opening a DM paints the right tick on my
       history immediately instead of showing a lone "Sent" until the peer
       happens to emit a fresh receipt. `null` when either side has read
       receipts off — that is a privacy answer, not a missing value. */
    peerLastReadMessageId: mid(dto.peerLastReadMessageId),
    peerLastDeliveredMessageId: mid(dto.peerLastDeliveredMessageId),
    mutedUntil,
    // `mutedUntil` is an instant, not a flag — a past value means the mute lapsed.
    muted: !!mutedUntil && new Date(mutedUntil).getTime() > Date.now(),
    pinned: !!dto.pinned,
    archived: !!dto.archived,
    isSaved,
    /* BF1 (CHAT_GROUPS.md §12) — server-backed, for the caller. */
    mentionsOnly: !!dto.mentionsOnly,
    unreadMentionCount: dto.unreadMentionCount ?? 0,
    firstUnreadMentionMessageId: mid(dto.firstUnreadMentionMessageId),
    jumpToUnreadAfterMessageId: mid(dto.jumpToUnreadAfterMessageId),
    peer,
    createdAt: dto.createdAt || null,
    time: timeAgo(at),
    displayTitle: isSaved ? 'Saved messages' : isGroup ? (dto.title || 'Group') : (peer?.full || dto.title || 'Conversation'),
    _author: isGroup ? null : peer,
  }
}

/** MemberResponse → view member row. */
export function memberFrom(dto) {
  if (!dto) return null
  /* GroupMemberService.members() loads the roster through `findActiveByIdIn`
     too, so a deleted member is a row with a userId and no name — same
     conclusive shape as a message sender. */
  const _author = authorFrom({
    id: dto.userId,
    username: dto.username,
    fullName: dto.fullName,
    deleted: !!dto.userId && !dto.username && !dto.fullName,
  })
  return {
    userId: dto.userId,
    username: dto.username || '',
    /* From `_author`, not `handleOf(dto.username)`: the fallback there is the
       literal 'member', which put "@member" under a deleted account. */
    handle: _author.handle,
    fullName: dto.fullName || _author.full,
    role: dto.role || 'MEMBER',
    status: dto.status || 'ACTIVE',
    joinedAt: dto.joinedAt || null,
    _author,
  }
}

/** MessageRequestResponse → view request row (stranger's first messages). */
export function requestFrom(dto) {
  if (!dto) return null
  const requester = authorFrom({
    id: dto.requesterId,
    username: dto.requesterUsername,
    fullName: dto.requesterFullName,
    deleted: !!dto.requesterId && !dto.requesterUsername && !dto.requesterFullName,
  })
  return {
    id: dto.id,
    conversationId: dto.conversationId || null,
    requesterId: dto.requesterId || null,
    requester,
    status: dto.status || 'PENDING',
    firstMessageId: mid(dto.firstMessageId),
    messageCount: dto.messageCount ?? 0,
    createdAt: dto.createdAt || null,
    time: timeAgo(dto.createdAt),
  }
}

/** ReactionSummary[] → view reactions (used by react/unreact/reactions). */
const reactionsFrom = (rows) => (rows || []).map(r => ({
  emoji: r?.emoji || '', count: r?.count ?? 0, reactedByMe: !!r?.reactedByMe,
}))

/** PresenceResponse[] → normalised rows ('online' | 'offline' lowercase). */
const presenceFrom = (rows) => (rows || []).map(p => ({
  userId: p?.userId,
  status: String(p?.status || p?.presenceStatus || 'offline').toLowerCase(),
  lastSeenEpochMs: p?.lastSeenEpochMs ?? null,
}))

/** ParticipantSummary → author card (seen-by lists, call rosters). */
export function participantFrom(dto) {
  if (!dto) return null
  const _author = authorFrom({
    id: dto.userId,
    username: dto.username,
    fullName: dto.fullName,
    deleted: !!dto.userId && !dto.username && !dto.fullName,
  })
  return {
    userId: dto.userId,
    username: dto.username || '',
    handle: _author.handle,
    fullName: dto.fullName || _author.full,
    _author,
  }
}

/** ChatSettingsResponse → view settings. Absent row = every switch ON. */
export function settingsFrom(dto) {
  return {
    readReceiptsEnabled: dto?.readReceiptsEnabled ?? true,
    lastSeenVisible: dto?.lastSeenVisible ?? true,
    typingIndicatorsEnabled: dto?.typingIndicatorsEnabled ?? true,
  }
}

/** ScheduledMessageResponse → view row (send-later queue). */
export function scheduledFrom(dto) {
  if (!dto) return null
  const status = dto.status || 'PENDING'
  return {
    id: dto.id,
    conversationId: dto.conversationId || null,
    type: dto.type || 'TEXT',
    body: dto.body || '',
    media: (dto.media || []).map(mediaFrom),
    replyToId: mid(dto.replyToId),
    scheduledAt: dto.scheduledAt || null,
    status,                                     // PENDING | SENT | CANCELLED | FAILED
    pending: status === 'PENDING',
    sentMessageId: mid(dto.sentMessageId),
    createdAt: dto.createdAt || null,
  }
}

/** DraftResponse → view draft. Conversation-wide. */
export function draftFrom(dto) {
  if (!dto) return null
  return {
    conversationId: dto.conversationId || null,
    body: dto.body || '',
    media: (dto.media || []).map(mediaFrom),
    replyToId: mid(dto.replyToId),
    updatedAt: dto.updatedAt || null,
    empty: !dto.body && !(dto.media || []).length,
  }
}

/* =========================================================
   SSE — the ONE per-user chat stream, /api/v1/messaging/stream
   ========================================================= */

const STREAM_PATH = '/api/v1/messaging/stream'

/* Wire event name → handler key. These are the documented `event:` names. */
const EVENT_HANDLER = {
  'connected':            'onConnected',
  'message.new':          'onMessage',
  'message.edited':       'onEdited',
  'message.deleted':      'onDeleted',
  /* Text moderation v2: `{conversationId, messageId, limited: true}` — NO text on the wire. */
  'message.updated':      'onUpdated',
  'message.reaction':     'onReaction',
  'receipt.read':         'onRead',
  'receipt.delivered':    'onDelivered',
  'typing':               'onTyping',
  'presence':             'onPresence',
  'conversation.updated': 'onConversation',
  'member.changed':       'onMember',
  'request.new':          'onRequest',
  /* `poll.updated` is viewer-NEUTRAL (no myVotes). */
  'poll.updated':         'onPoll',
  /* ---- chat v2 (docs/chat/CHAT_MEDIA_LOCATION.md §5, CHAT_GROUPS.md §5). They carry their own payloads and reach
     subscribers through the `onAny` firehose; the handler keys exist so the dispatcher registers the listeners. ---- */
  'attachment.ready':     'onAttachment',   // sender only: { attachment: AttachmentView }
  'attachment.updated':   'onAttachment',   // sender only: FAILED / BLOCKED (+ failCode)
  'live_location.update': 'onLive',         // viewers with the map open: { liveLocation }
  'live_location.ended':  'onLive',         // everyone in the chat, once
  'voice.heard':          'onVoiceHeard',   // sender only
  'member.added':         'onMemberAdded',
  'member.removed':       'onMemberRemoved',
  'group.join_request':   'onJoinRequest',  // admins
  'group.invitation':     'onInvitation',   // the invitee
  'pin.changed':          'onPin',
  /* BF1 §15.8 */
  'view_once.opened':      'onViewOnce',     // the sender: { attachmentId, messageId, userId, allOpened }
  'attachment.taken_down': 'onTakenDown',    // every member: drop the bubble's media
  'group.event':           'onGroupEvent',   // every member: { change, event: EventView }
}

/* normalizeEventName turns every `_` into `.`, which is right for the MESSAGE_NEW spelling but would mangle the
   two wire names that really contain an underscore. */
const EVENT_ALIAS = {
  'live.location.update': 'live_location.update',
  'live.location.ended': 'live_location.ended',
  'group.join.request': 'group.join_request',
  'view.once.opened': 'view_once.opened',
  'attachment.taken.down': 'attachment.taken_down',
}

/* An unnamed `message` frame (or a server that switched casing) carries its own
   discriminator — MESSAGE_NEW / message.new / RECEIPT_READ … Normalise both
   spellings onto the dotted lower-case name so routing can never silently die. */
function normalizeEventName(name) {
  return String(name || '').trim().toLowerCase().replace(/_/g, '.')
}

/** Adapt a raw SSE payload into VIEW shapes — consumers never see DTOs.
 *  `type` is always the dotted wire name so a generic subscriber can switch on it. */
function adaptEvent(type, d = {}) {
  switch (type) {
    case 'message.new':
      return { type, conversationId: d.conversationId, message: msgFrom(d.message) }
    case 'message.edited':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), body: d.body || '', editedAt: d.editedAt || null }
    case 'message.deleted':
      /* The actor rides under whichever name the server uses; all three are
         read because this is the ONLY place the deleter is ever knowable —
         the message row itself comes back without one. */
      return {
        type, conversationId: d.conversationId, messageId: mid(d.messageId),
        userId: d.userId || d.deletedBy || d.actorId || null,
      }
    case 'message.updated':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), limited: d.limited === true }
    case 'message.reaction':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), userId: d.userId, emoji: d.emoji || '', added: !!d.added }
    case 'receipt.read':
      return { type, conversationId: d.conversationId, userId: d.userId, lastReadMessageId: mid(d.lastReadMessageId) }
    case 'receipt.delivered':
      return { type, conversationId: d.conversationId, userId: d.userId, messageId: mid(d.messageId) }
    case 'typing':
      return {
        type, conversationId: d.conversationId, userId: d.userId, isTyping: !!d.isTyping,
        // Optional richer state ("recording a voice note", "sending a photo").
        // `activity` is a documented event field (realtime.md §2) — TYPING ·
        // RECORDING_VOICE · SENDING_* · CHOOSING_STICKER · … — parsed leniently
        // server-side, so an absent/unknown value degrades to plain "typing…".
        activity: d.activity || d.typingActivity || null,
      }
    case 'presence':
      return {
        type, userId: d.userId,
        presenceStatus: d.presenceStatus || null,
        status: String(d.presenceStatus || 'offline').toLowerCase(),
        lastSeenEpochMs: d.lastSeenEpochMs ?? null,
      }
    case 'conversation.updated':
      return { type, conversationId: d.conversationId, conversation: d.conversation ? convoFrom(d.conversation) : null, memberChange: d.memberChange || null }
    case 'member.changed':
      return { type, conversationId: d.conversationId, userId: d.userId, memberChange: d.memberChange || null, role: d.role || null }
    case 'request.new':
      return { type, conversationId: d.conversationId, request: requestFrom(d.request) }

    /* ---- polls ---- */
    case 'poll.updated':
      /* The aggregate is viewer-neutral: `myVotes` is absent, so merging this
         wholesale over a local poll would wipe the viewer's own selection.
         Consumers must keep their `myVotes` and take only the counts. */
      return { type, messageId: mid(d.messageId), poll: pollFrom(d.poll), conversationId: d.conversationId || null }

    default:
      return { type, ...d }
  }
}

/**
 * Open the per-user chat stream. Returns an unsubscribe fn.
 *
 * Hardening (mirrors realtime.js / stories.js):
 *  - the JWT is read INSIDE connect() on every attempt — the access token rotates
 *    ~hourly via the 401 refresh, and a long-lived tab will reconnect after that;
 *    capturing it once would re-dial forever with a dead token.
 *  - both the dotted lower-case event names AND the unnamed `message` frame are
 *    handled (EventSource delivers each frame to exactly one listener, so nothing
 *    double-fires and a server-side casing change can't kill live updates).
 *  - a 45s-silence watchdog (3 missed 15s beats — overview.md §3's ">2×
 *    cadence" rule) closes BEFORE reconnecting, so we never hold two sockets
 *    and trip the per-user SSE cap.
 *  - readyState 2 (hard close — usually an expired token) self-heals like
 *    notifications.js: ONE single-flight refreshSession() per 8s window, then
 *    a fresh dial with the rotated token. Without it an idle screen re-dialed
 *    the same dead token every watchdog tick and the stream stayed dark until
 *    an unrelated REST call happened to refresh the session. `onError`
 *    still fires with the readyState for consumers that surface state.
 */
function stream(handlers = {}) {

  /* Mock mode: EventSource does not pass through request(), so nothing can
     intercept it — opening one only retry-loops against a server that is not
     running. Report connected and stay silent. */
  if (mockEnabled()) {
    let stopped = false
    const t = setTimeout(() => handlers.onConnected?.({ mock: true }), 0)
    return () => { stopped = true; clearTimeout(t) }
  }
  let es = null
  let closed = false
  let healing = false
  let lastBeat = Date.now()
  /* Redial pacing (docs/chat/BRIEF.md §15): exponential with jitter, capped at 30 s, reset by a successful open, so a
     server restart is not met by every phone at once. The rule lives in packages/chat-core. */
  let attempt = 0
  let retryTimer = null
  const redialSoon = () => {
    if (closed) return
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => {
      retryTimer = null
      if (closed) return
      try { es?.close() } catch { /* noop */ }
      lastBeat = Date.now()
      connect()
    }, reconnectDelay(attempt++))
  }

  /* `parseJson`, not `JSON.parse`: a live frame carries the same 18-digit
     Snowflakes as the REST payloads, and an id that lost precision would not match
     the one already in the message map. */
  const parse = (e) => { try { return parseJson(e.data) } catch { return {} } }

  const dispatch = (rawName, data) => {
    lastBeat = Date.now()
    const normalized = normalizeEventName(rawName || data?.eventType || data?.type)
    const type = EVENT_ALIAS[normalized] || normalized
    if (type === 'heartbeat' || !type) return
    const key = EVENT_HANDLER[type]
    const evt = adaptEvent(type, data)
    handlers[key]?.(evt)
    handlers.onAny?.(evt)          // optional firehose (ChatContext re-broadcasts to subscribers)
  }

  const connect = () => {
    if (closed) return
    const { token, headers } = streamAuth()
    es = new EventSource(`${API_BASE}${STREAM_PATH}`, { withCredentials: true, headers })

    for (const name of Object.keys(EVENT_HANDLER)) {
      es.addEventListener(name, (e) => dispatch(name, parse(e)))
      // defensive: some deploys emit the raw enum (MESSAGE_NEW) as the event name
      const upper = name.toUpperCase().replace(/\./g, '_')
      if (upper !== name) es.addEventListener(upper, (e) => dispatch(name, parse(e)))
    }
    es.addEventListener('open', () => { attempt = 0; lastBeat = Date.now() })
    es.addEventListener('heartbeat', () => { lastBeat = Date.now() })
    es.addEventListener('HEARTBEAT', () => { lastBeat = Date.now() })
    es.onmessage = (e) => dispatch(null, parse(e))     // unnamed frames → route by payload
    es.onerror = () => {
      const state = es?.readyState ?? 2
      handlers.onError?.(state)
      /* Hard-close heal (mirrors notifications.js): on native every error is
         terminal, and the usual cause is an expired access token — re-dialing
         with the same token is what kept the stream dark. One refresh through
         the single-flight funnel, then a fresh dial with the rotated token. */
      if (state === 2 && !closed && !healing) {
        healing = true
        /* `token` is what THIS dial carried: if it was rotated meanwhile, the funnel refreshes nothing. */
        refreshSession(token).catch(() => null).then(() => {
          healing = false
          redialSoon()
        })
      }
    }
  }
  connect()

  /* Network back (Wi-Fi rejoined, airplane mode off): redial now if the stream has gone quiet, without waiting for
     the backoff or the watchdog. */
  const offNetwork = onNetworkRegained(() => {
    if (closed || Date.now() - lastBeat < 20000) return
    attempt = 0
    clearTimeout(retryTimer)
    retryTimer = null
    try { es?.close() } catch { /* noop */ }
    lastBeat = Date.now()
    connect()
  })

  const watchdog = setInterval(() => {
    if (closed) return
    // 3 missed 15s beats — overview.md §3's ">2× cadence" wedged-proxy rule.
    if (Date.now() - lastBeat > 45000) {
      try { es?.close() } catch { /* noop */ }
      lastBeat = Date.now()
      connect()
    }
  }, 15000)

  return () => {
    closed = true
    clearInterval(watchdog)
    clearTimeout(retryTimer)
    offNetwork()
    try { es?.close() } catch { /* noop */ }
    es = null
  }
}

/* =========================================================
   The service object
   ========================================================= */

export const chat = {
  /* ---------- conversations (Postgres, page/size) ---------- */
  conversations: {
    async list({ page = 0, size = 30 } = {}) {
      return pageOf(await http.get('/api/v1/conversations', { page, size }), convoFrom)
    },
    async archived({ page = 0, size = 30 } = {}) {
      return pageOf(await http.get('/api/v1/conversations/archived', { page, size }), convoFrom)
    },
    async create(body) { return convoFrom(await http.post('/api/v1/conversations', body)) },
    createDirect(recipientId) { return chat.conversations.create({ type: 'DIRECT', recipientId }) },
    createGroup({ title, description, memberIds = [], avatarKey } = {}) {
      return chat.conversations.create({
        type: 'GROUP', title, memberIds,
        description: description || undefined,
        avatarKey: avatarKey || undefined,
      })
    },
    async get(id)            { return convoFrom(await http.get(`/api/v1/conversations/${id}`)) },
    // { title?, description?, avatarKey?, settings? } — null fields are left unchanged.
    async update(id, body)   { return convoFrom(await http.patch(`/api/v1/conversations/${id}`, body)) },
    remove(id)               { return http.del(`/api/v1/conversations/${id}`) },                           // 204
    read(id, lastReadMessageId) { return http.post(`/api/v1/conversations/${id}/read`, { lastReadMessageId }) },
    /** Flag the thread unread in MY inbox until I next open it. Purely
     *  personal: no receipt, nothing broadcast, cleared by the next …/read. */
    unread(id)               { return http.post(`/api/v1/conversations/${id}/unread`, {}) },
    mute(id, mutedUntil)     { return http.post(`/api/v1/conversations/${id}/mute`, { mutedUntil: mutedUntil ?? null }) },  // null = unmute
    pin(id, pinned)          { return http.post(`/api/v1/conversations/${id}/pin`, { pinned: !!pinned }) },
    archive(id, archived)    { return http.post(`/api/v1/conversations/${id}/archive`, { archived: !!archived }) },
    /** Conversation-wide auto-delete. `0` turns it off. Applies a Cassandra
     *  TTL to messages sent AFTER this call — existing rows never expire. */
    disappearing(id, seconds) { return http.post(`/api/v1/conversations/${id}/disappearing`, { seconds: Math.max(0, Number(seconds) || 0) }) },
  },

  /* ---------- messages (Cassandra, cursor paging) ---------- */
  messages: {
    /** Newest → older. Pass the previous `nextCursor` to walk back. */
    async page(convId, { cursor, limit = 40 } = {}) {
      const res = await http.get(`/api/v1/conversations/${convId}/messages`, { cursor, limit: clampLimit(limit) })
      return {
        items: (res?.items || []).map(msgFrom),
        nextCursor: res?.nextCursor ?? null,
        hasMore: !!res?.hasMore,
      }
    },
    /** Gap-sync after a reconnect: everything ASCENDING after `afterId`. */
    async sync(convId, afterId, limit = 100) {
      const rows = await http.get(`/api/v1/conversations/${convId}/messages/sync`, { after: afterId ?? undefined, limit: clampLimit(limit, 100) })
      return (rows || []).map(msgFrom)
    },
    /** Catch-up by number: everything numbered after `seq`, oldest first. Repeat while `hasMore`; move the cursor to
     *  `upToSeq` (it also covers numbers this reader may not see). */
    async afterSeq(convId, seq, limit = 100) {
      const res = await http.get(`/api/v1/conversations/${convId}/messages/after-seq`, { seq: Math.max(0, seq || 0), limit: clampLimit(limit, 100) })
      return {
        items: (res?.items || []).map(msgFrom),
        upToSeq: Number(res?.upToSeq) || 0,
        lastSeq: Number(res?.lastSeq) || 0,
        hasMore: !!res?.hasMore,
      }
    },
    /** `opts` forwards an AbortSignal — ChatSearchPanel cancels in-flight
     *  queries as you type so a slow earlier response can't land after a
     *  newer one and clobber the results. */
    async search(convId, q, limit = 30, opts) {
      const rows = await http.get(`/api/v1/conversations/${convId}/messages/search`, { q, limit: clampLimit(limit, 30) }, opts)
      return (rows || []).map(msgFrom)
    },
    /** `clientNonce` makes the send idempotent AND lets the sender reconcile its
     *  own optimistic bubble when the echo arrives on the stream.
     *
     *  The typed payload must MATCH `type` — a `location` on a TEXT, or a
     *  LOCATION with no `location`, is a 400. Each one is therefore attached
     *  only under its own type rather than "whatever the caller passed", so a
     *  composer that forgets to clear stale state cannot poison the send. */
    async send(convId, { clientNonce, type = 'TEXT', body, replyToId, media, silent, poll, location, contact, viewOnce } = {}) {
      return msgFrom(await http.post(`/api/v1/conversations/${convId}/messages`, {
        clientNonce, type, body,
        replyToId: replyToId ?? undefined,
        media: media || undefined,
        silent: silent ? true : undefined,          // delivered normally, no push
        /* BF1 §15.2: exactly one uploaded IMAGE / VOICE attachment; the server refuses anything else (400 VIEW_ONCE_KIND). */
        viewOnce: viewOnce ? true : undefined,
        poll:     type === 'POLL'     ? poll     : undefined,
        location: type === 'LOCATION' ? location : undefined,
        contact:  type === 'CONTACT'  ? contact  : undefined,
      }))
    },
    /** Multipart send. `replyToId` is sent best-effort: the documented parts
     *  are clientNonce/body/files, so a backend that ignores it simply posts
     *  an unthreaded attachment rather than failing the upload. `durationMs`
     *  and `waveform` ride the same way for voice notes — verified live that
     *  today's backend drops them (the echo carries neither), so until it
     *  learns the parts a receiver first paints a 0:00 clock and the
     *  synthetic id-seeded waveform; the moment the backend stores them,
     *  every receiver gets the real length and the real shape for free. */
    async sendFiles(convId, { clientNonce, body, files = [], replyToId, durationMs, waveform, onProgress, signal } = {}) {
      const fd = new FormData()
      fd.append('clientNonce', clientNonce)
      if (body) fd.append('body', body)
      if (replyToId != null) fd.append('replyToId', String(replyToId))
      if (durationMs != null) fd.append('durationMs', String(Math.round(durationMs)))
      if (waveform) fd.append('waveform', waveform)
      for (const f of files) fd.append('files', f)          // repeatable part name
      /* uploadX (RN XHR) when the caller wants progress/cancel — the native
         layer streams {uri} parts directly, no fetchable-parts shim needed.
         Without them, the expo/fetch funnel stays exactly as before. */
      return msgFrom(await (onProgress || signal
        ? http.uploadX(`/api/v1/conversations/${convId}/messages/upload`, fd, { onProgress, signal })
        : http.upload(`/api/v1/conversations/${convId}/messages/upload`, fd)))
    },
    async get(messageId)          { return msgFrom(await http.get(`/api/v1/messages/${messageId}`)) },   // full reaction detail
    async edit(messageId, body)   { return msgFrom(await http.patch(`/api/v1/messages/${messageId}`, { body })) },
    /** Two WhatsApp-style deletes behind one verb, selected by `scope`:
     *   'everyone' (default) — tombstone for ALL members (sender or a group
     *                          admin only); the stub stays in the timeline.
     *   'me'                 — hide from MY page/sync/search/starred only;
     *                          works on ANY readable message, no broadcast. */
    remove(messageId, scope = 'everyone') {
      return http.del(`/api/v1/messages/${messageId}`, { query: { scope } })                             // 204
    },
    async forward(messageId, targetConversationId, clientNonce) {
      return msgFrom(await http.post(`/api/v1/messages/${messageId}/forward`, { targetConversationId, clientNonce }))
    },
    delivered(messageId)          { return http.post(`/api/v1/messages/${messageId}/delivered`, {}) },
    async react(messageId, emoji) { return reactionsFrom(await http.post(`/api/v1/messages/${messageId}/react`, { emoji })) },
    async unreact(messageId)      { return reactionsFrom(await http.del(`/api/v1/messages/${messageId}/react`)) },
    async reactions(messageId)    { return reactionsFrom(await http.get(`/api/v1/messages/${messageId}/reactions`)) },
    pin(convId, messageId)        { return http.post(`/api/v1/conversations/${convId}/messages/${messageId}/pin`, {}) },
    unpin(convId, messageId)      { return http.del(`/api/v1/conversations/${convId}/messages/${messageId}/pin`) },
    async pinned(convId)          { return ((await http.get(`/api/v1/conversations/${convId}/pinned`)) || []).map(msgFrom) },

    /* ---- starred (private bookmarks) ----
       A star is per-viewer, invisible to everyone else, survives edits, and is
       dropped when the message is deleted for everyone. Both writes are
       idempotent; the flag rides back on `MessageResponse.starred`. */
    star(messageId)               { return http.post(`/api/v1/messages/${messageId}/star`, {}) },        // 200
    unstar(messageId)             { return http.del(`/api/v1/messages/${messageId}/star`) },             // 204
    /** My starred messages across ALL conversations, most-recently-starred
     *  first. Postgres-paged but returns a bare List, not a Spring Page. */
    async starred({ page = 0, size = 30 } = {}) {
      const rows = await http.get('/api/v1/messaging/starred', { page, size })
      return (rows || []).map(msgFrom)
    },

    /** Group "Seen by". Symmetrically gated: EMPTY if I turned read receipts
     *  off, and readers who turned theirs off are omitted. Excludes the
     *  sender. An empty array is a normal answer, not an error. */
    async seenBy(messageId) {
      const rows = await http.get(`/api/v1/messages/${messageId}/seen-by`)
      return (rows || []).map(participantFrom).filter(Boolean)
    },

    /* ---- shared-media gallery ----
       Backed by the `media_by_conversation` index (one row per attachment,
       plus LINK rows for bodies containing a URL) — NOT a timeline scan, so it
       stays cheap on a conversation with fifty thousand messages. An album comes back
       once, as its single message. */
    async media(convId, { kind, before, limit = 40 } = {}) {
      const rows = await http.get(`/api/v1/conversations/${convId}/media`, {
        kind: kind || undefined, before: before || undefined, limit: clampLimit(limit),
      })
      return (rows || []).map(msgFrom).filter(Boolean)
    },

    /* ---- in-post polls ----
       Every write broadcasts `poll.updated` with the viewer-NEUTRAL aggregate,
       so the caller keeps its own `myVotes` and takes only the counts. Quiz
       answers are final: `retractVote` 400s on a quiz by design. */
    async vote(messageId, optionIndexes) {
      const idx = (Array.isArray(optionIndexes) ? optionIndexes : [optionIndexes]).map(Number)
      return pollFrom(await http.post(`/api/v1/messages/${messageId}/poll/votes`, { optionIndexes: idx }))
    },
    async retractVote(messageId) {
      return pollFrom(await http.del(`/api/v1/messages/${messageId}/poll/votes`))
    },
    /** Author, or an admin holding `canEditMessages`. */
    async closePoll(messageId) {
      return pollFrom(await http.post(`/api/v1/messages/${messageId}/poll/close`, {}))
    },
  },

  /* ---------- drafts (per conversation, PER USER, server-side) ----------
     A half-written message follows the account across devices. One row per
     (conversation, user) — `save` overwrites rather than appends. Sending into
     the conversation clears it server-side, so the client must not re-save a
     draft it has just sent or the cleared row comes straight back. */
  drafts: {
    async get(convId) {
      // 404 is the documented answer for "no draft", not a failure — quiet
      // keeps DRAFT_NOT_FOUND out of the error log on every thread open.
      try { return draftFrom(await http.get(`/api/v1/conversations/${convId}/draft`, undefined, { quiet: [404] })) }
      catch (e) { if (e?.status === 404) return null; throw e }
    },
    async save(convId, { body, media, replyToId } = {}) {
      return draftFrom(await http.put(`/api/v1/conversations/${convId}/draft`, {
        body: body || '',
        media: media?.length ? media : undefined,
        replyToId: replyToId ?? undefined,
      }))
    },
    discard(convId) { return http.del(`/api/v1/conversations/${convId}/draft`) },    // 204, idempotent
  },

  /* ---------- scheduled (send-later) messages ----------
     The row lives in Postgres; a poller fires it through the NORMAL send path
     ~every 15s, so permission, idempotency, fan-out and realtime are identical
     to a live send. Permission is re-checked at fire time: a message queued
     before you were blocked/removed lands FAILED, never delivered. */
  scheduled: {
    async create(convId, { scheduledAt, clientNonce, type = 'TEXT', body, replyToId, media, silent } = {}) {
      return scheduledFrom(await http.post(`/api/v1/conversations/${convId}/messages/schedule`, {
        scheduledAt, clientNonce, type, body,
        replyToId: replyToId ?? undefined, media: media || undefined,
        silent: silent ? true : undefined,   // rides to fire time: no bell fan-out when it lands
      }))
    },
    /** My still-PENDING queue for this conversation, soonest first. */
    async list(convId) {
      const rows = await http.get(`/api/v1/conversations/${convId}/scheduled`)
      return (rows || []).map(scheduledFrom).filter(Boolean)
    },
    cancel(scheduledId) { return http.del(`/api/v1/messaging/scheduled/${scheduledId}`) },               // 204
  },

  /* ---------- chat privacy settings (the symmetric gates) ----------
     Read receipts and last-seen are RECIPROCAL — turning yours off stops you
     sending AND receiving that signal. Typing is one-way (off = you emit
     none, you still see others'). A user with no row behaves as all-on. */
  settings: {
    async get()          { return settingsFrom(await http.get('/api/v1/messaging/settings')) },
    /** Partial: omit a field to leave it unchanged. Returns the full state. */
    async update(patch)  { return settingsFrom(await http.put('/api/v1/messaging/settings', patch || {})) },
  },

  /* ---------- realtime + misc ---------- */
  /* ---------- group membership ---------- */
  members: {
    /** Default size 30 — the documented server default for this list, kept in
     *  sync so an argument-less call and a bare GET agree. Every real call
     *  site passes an explicit size anyway (the info panel asks for 256, the
     *  whole-roster cutoff). */
    async list(convId, { page = 0, size = 30 } = {}) {
      return pageOf(await http.get(`/api/v1/conversations/${convId}/members`, { page, size }), memberFrom)
    },
    add(convId, userIds)                { return http.post(`/api/v1/conversations/${convId}/members`, { userIds }) },
    remove(convId, userId)              { return http.del(`/api/v1/conversations/${convId}/members/${userId}`) },
    setRole(convId, userId, role)       { return http.post(`/api/v1/conversations/${convId}/members/${userId}/role`, { role }) },        // ADMIN | MEMBER
    restrict(convId, userId, restricted){ return http.post(`/api/v1/conversations/${convId}/members/${userId}/restrict`, { restricted: !!restricted }) },
    leave(convId)                       { return http.post(`/api/v1/conversations/${convId}/leave`, {}) },
    transferOwner(convId, newOwnerId)   { return http.post(`/api/v1/conversations/${convId}/transfer-owner`, { newOwnerId }) },
    /** → { conversationId, token, expiresAt, maxUses, useCount } — kept raw (no view shape needed). */
    createInvite(convId, { expiresInHours, maxUses, requiresApproval } = {}) {
      return http.post(`/api/v1/conversations/${convId}/invite-link`, {
        expiresInHours: expiresInHours ?? undefined, maxUses: maxUses ?? undefined,
        requiresApproval: requiresApproval ? true : undefined,
      })
    },
    revokeInvite(convId)                { return http.del(`/api/v1/conversations/${convId}/invite-link`) },
    /** Redeem an invite token. The wire answer is a `JoinByTokenResponse`
     *  envelope `{ status, conversation }` — and `conversation` is NULL when
     *  the link requires approval (`PENDING_APPROVAL`: the use is consumed and
     *  a join request is filed, so this is a success, not an error). Older
     *  deployments answered with the bare conversation; the unwrap tolerates
     *  both. Callers branch on `pending`, never on the body alone. */
    async join(token) {
      const res = await http.post('/api/v1/conversations/join', { token })
      const dto = res?.conversation ?? (res?.id ? res : null)
      /* Chat v2 answers REQUESTED where the older build said PENDING_APPROVAL — both mean "a join request was filed". */
      const pending = res?.status === 'PENDING_APPROVAL' || res?.status === 'REQUESTED'
      return {
        status: res?.status || (dto ? 'JOINED' : 'PENDING_APPROVAL'),
        pending,
        conversation: dto ? convoFrom(dto) : null,
      }
    },
  },

  /* ---------- message requests (strangers get 3 pre-acceptance messages) ---------- */
  requests: {
    async list({ status = 'PENDING', page = 0, size = 20 } = {}) {
      return pageOf(await http.get('/api/v1/message-requests', { status, page, size }), requestFrom)
    },
    async count()   { const r = await http.get('/api/v1/message-requests/count'); return r?.count ?? 0 },
    accept(id)      { return http.post(`/api/v1/message-requests/${id}/accept`, {}) },
    decline(id)     { return http.post(`/api/v1/message-requests/${id}/decline`, {}) },
    block(id)       { return http.post(`/api/v1/message-requests/${id}/block`, {}) },
  },

  /* ---------- realtime + misc ---------- */
  /** Batch presence lookup. Empty input short-circuits (never send `userIds=`). */
  async presence(userIds) {
    const ids = (Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean)
    if (!ids.length) return []
    return presenceFrom(await http.get('/api/v1/presence', { userIds: ids.join(',') }))
  },
  /** `activity` (TYPING | RECORDING_VOICE | SENDING_PHOTO | SENDING_VIDEO |
   *  SENDING_VOICE | SENDING_FILE) is an optional extra the receiver renders
   *  Telegram-style; servers that only know `isTyping` simply ignore it. */
  typing(convId, isTyping, activity) {
    return http.post(`/api/v1/conversations/${convId}/typing`, {
      isTyping: !!isTyping, ...(isTyping && activity ? { activity } : {}),
    })
  },
  async unreadCount()      { const r = await http.get('/api/v1/messaging/unread-count'); return r?.count ?? 0 },
  async searchAll(q, limit = 30, opts) {
    const rows = await http.get('/api/v1/messaging/search', { q, limit: clampLimit(limit, 30) }, opts)
    return (rows || []).map(msgFrom)
  },

  /** Idempotency key for a send. randomUUID is unavailable on older Safari and
   *  in non-secure contexts, so fall back to time + randomness. */
  newNonce() {
    const uuid = globalThis.crypto?.randomUUID?.()
    if (uuid) return uuid
    return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  },

  stream,
}
