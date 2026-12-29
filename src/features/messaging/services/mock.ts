/* =========================================================
   In-memory chat adapter — implements ChatGateway with no
   network, no React and no fixtures module. Previews and unit
   tests register it through the composition root.

   · Seeded, deterministic data: fixed users, six conversations
     (DMs, two groups, an archived thread, a pending message
     request), Snowflake-style string ids, one poll.
   · Mutations really change the state: send / edit / delete /
     react / star / pin / read / mute / archive / members /
     requests / drafts / scheduled all round-trip.
   · Failures throw ApiError with the backend's real codes
     (CONVERSATION_NOT_FOUND, MESSAGE_NOT_FOUND, NOT_A_MEMBER,
     ADMINS_ONLY, READ_ONLY, NOT_OWNER, INVITE_NOT_FOUND, …).
   · `stream()` is inert apart from an in-process fan-out: local
     mutations emit the same adapted events the SSE layer would,
     so a screen under test sees its own writes echo back.

   Pass `{ now }` for a frozen clock in tests.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { authorFrom, timeAgo } from '@/shared/api/adapters.js'
import { cmpId, gtId, maxId } from '@/shared/api/ids.js'
import type {
  ChatAuthor, ChatConversation, ChatDraft, ChatGateway, ChatInviteLink, ChatListPage, ChatMedia,
  ChatMember, ChatMessage, ChatMessageRequest, ChatPoll, ChatPresence, ChatPrivacySettings,
  ChatReaction, ChatScheduledMessage, ChatStreamEvent, ChatStreamHandlers,
} from '../types'

export interface ChatMockOptions {
  /** Clock override (epoch ms). Defaults to Date.now. */
  now?: () => number
}

const ME = 'u-me'
const SNOWFLAKE_BASE = BigInt('355456387759665000')

interface UserRec { id: string; username: string; fullName: string; role?: string; verified?: boolean }

const USERS: UserRec[] = [
  { id: ME, username: 'you', fullName: 'You' },
  { id: 'u-aisha', username: 'aisha.karim', fullName: 'Aisha Karim', verified: true, role: 'SCHOLAR' },
  { id: 'u-omar', username: 'omar.h', fullName: 'Omar Haddad' },
  { id: 'u-layla', username: 'layla.s', fullName: 'Layla Saleh' },
  { id: 'u-yusuf', username: 'yusuf.t', fullName: 'Yusuf Tahir', role: 'RESEARCHER', verified: true },
  { id: 'u-maryam', username: 'maryam.n', fullName: 'Maryam Nasser' },
  { id: 'u-ibrahim', username: 'ibrahim.z', fullName: 'Ibrahim Zaki' },
]

interface PollRec {
  question: string
  options: { text: string; voters: Set<string> }[]
  multi: boolean
  anonymous: boolean
  quiz: boolean
  correct: number | null
  explanation: string
  closed: boolean
}

interface MsgRec {
  id: string
  convId: string
  senderId: string
  type: string
  body: string
  media: ChatMedia[]
  replyToId: string | null
  forwardedFrom: any
  mentions: any[]
  reactions: Map<string, string>
  editedAt: string | null
  deleted: boolean
  deletedBy: string | null
  systemEvent: any
  createdAt: string
  poll: PollRec | null
  location: any
  contact: any
  nonce: string | null
  hiddenFor: Set<string>
}

interface MemberRec { userId: string; role: string; status: string; joinedAt: string }

interface ConvRec {
  id: string
  type: 'DIRECT' | 'GROUP'
  title: string
  description: string
  ownerId: string | null
  members: MemberRec[]
  messages: MsgRec[]
  createdAt: string
  groupSettings: Record<string, any> | null
  disappearingSeconds: number
  lastReadMessageId: string | null
  peerLastReadMessageId: string | null
  markedUnread: boolean
  mutedUntil: string | null
  pinned: boolean
  archived: boolean
  pinnedMessages: string[]
  draft: ChatDraft | null
  /** Invisible to me until accepted (message request). */
  requestId: string | null
  invite: { token: string; expiresAt: string | null; maxUses: number | null; useCount: number; approval: boolean } | null
}

interface RequestRec { id: string; convId: string; requesterId: string; status: string; firstMessageId: string | null; messageCount: number; createdAt: string }
interface ScheduledRec { id: string; convId: string; type: string; body: string; media: ChatMedia[]; replyToId: string | null; scheduledAt: string; status: string; sentMessageId: string | null; createdAt: string }

function fail(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message, { errorCode: code, message })
}

function paged<T>(all: T[], page = 0, size = 30): ChatListPage<T> {
  const start = page * size
  return { items: all.slice(start, start + size), total: all.length, hasMore: start + size < all.length, page }
}

const clamp = (n: number | undefined, dflt: number) => Math.min(100, Math.max(1, Number(n) || dflt))

export function createChatMock(opts: ChatMockOptions = {}): ChatGateway {
  const now = opts.now ?? Date.now
  let idSeq = 0
  let stamp = 0
  const nextId = () => String(SNOWFLAKE_BASE + BigInt(++idSeq))
  /** Strictly increasing ISO instants so ordering never ties. */
  const iso = (agoMs = 0) => new Date(now() - agoMs + ++stamp).toISOString()

  const user = (id: string) => USERS.find(u => u.id === id)
  const author = (id: string | null): ChatAuthor => {
    const u = id ? user(id) : undefined
    return authorFrom({ id: u?.id ?? id ?? '', username: u?.username, fullName: u?.fullName, role: u?.role, verified: u?.verified }) as ChatAuthor
  }

  /* ---------- seed ---------- */

  const convs = new Map<string, ConvRec>()
  const requests: RequestRec[] = []
  const scheduled: ScheduledRec[] = []
  const starred = new Set<string>()
  let settings: ChatPrivacySettings = { readReceiptsEnabled: true, lastSeenVisible: true, typingIndicatorsEnabled: true }
  const presenceRows = new Map<string, ChatPresence>([
    ['u-aisha', { userId: 'u-aisha', status: 'online', lastSeenEpochMs: null }],
    ['u-omar', { userId: 'u-omar', status: 'offline', lastSeenEpochMs: now() - 3_600_000 }],
    ['u-layla', { userId: 'u-layla', status: 'offline', lastSeenEpochMs: now() - 86_400_000 }],
    ['u-yusuf', { userId: 'u-yusuf', status: 'online', lastSeenEpochMs: null }],
  ])
  const subscribers = new Set<ChatStreamHandlers>()

  const member = (userId: string, role = 'MEMBER', status = 'ACTIVE'): MemberRec => ({ userId, role, status, joinedAt: iso(30 * 86_400_000) })

  function addMsg(conv: ConvRec, senderId: string, body: string, agoMs: number, extra: Partial<MsgRec> = {}): MsgRec {
    const m: MsgRec = {
      id: nextId(), convId: conv.id, senderId, type: 'TEXT', body, media: [], replyToId: null, forwardedFrom: null,
      mentions: [], reactions: new Map(), editedAt: null, deleted: false, deletedBy: null, systemEvent: null,
      createdAt: iso(agoMs), poll: null, location: null, contact: null, nonce: null, hiddenFor: new Set(), ...extra,
    }
    conv.messages.push(m)
    return m
  }

  function newConv(partial: Partial<ConvRec> & Pick<ConvRec, 'id' | 'type' | 'members'>): ConvRec {
    const c: ConvRec = {
      title: '', description: '', ownerId: null, messages: [], createdAt: iso(30 * 86_400_000), groupSettings: null,
      disappearingSeconds: 0, lastReadMessageId: null, peerLastReadMessageId: null, markedUnread: false, mutedUntil: null,
      pinned: false, archived: false, pinnedMessages: [], draft: null, requestId: null, invite: null, ...partial,
    }
    convs.set(c.id, c)
    return c
  }

  const HOUR = 3_600_000
  const DAY = 24 * HOUR

  // 1. DM with Aisha — two unread at the tail.
  const dmAisha = newConv({ id: 'c-aisha', type: 'DIRECT', members: [member(ME), member('u-aisha')] })
  addMsg(dmAisha, ME, 'Assalamu alaykum, did you get a chance to look at the draft?', 5 * HOUR)
  addMsg(dmAisha, 'u-aisha', 'Wa alaykum assalam! Yes, reading it tonight.', 4 * HOUR)
  const dmReadMark = addMsg(dmAisha, ME, 'Take your time. The sources section is the long one.', 3 * HOUR)
  addMsg(dmAisha, 'u-aisha', 'Finished the first half — the citations are very clean.', 90 * 60_000)
  addMsg(dmAisha, 'u-aisha', 'One question on footnote 12, call later?', 80 * 60_000)
  dmAisha.lastReadMessageId = dmReadMark.id
  dmAisha.peerLastReadMessageId = dmReadMark.id

  // 2. Pinned DM with Omar.
  const dmOmar = newConv({ id: 'c-omar', type: 'DIRECT', members: [member(ME), member('u-omar')], pinned: true })
  addMsg(dmOmar, 'u-omar', 'Sent you the scan of the manuscript.', 2 * DAY)
  const omarLast = addMsg(dmOmar, ME, 'Received, thank you. Looks legible.', 2 * DAY - HOUR)
  dmOmar.lastReadMessageId = omarLast.id
  dmOmar.peerLastReadMessageId = omarLast.id

  // 3. Group I own, with a poll.
  const study = newConv({
    id: 'c-study', type: 'GROUP', title: 'Fiqh study circle', description: 'Weekly readings and Q&A.',
    ownerId: ME, groupSettings: { slowModeSeconds: 0, onlyAdminsCanPost: false },
    members: [member(ME, 'OWNER'), member('u-aisha', 'ADMIN'), member('u-omar'), member('u-layla'), member('u-yusuf')],
  })
  addMsg(study, 'u-aisha', 'Welcome everyone. This week: chapter 4.', DAY)
  addMsg(study, 'u-layla', 'Can we move the session to Thursday?', 20 * HOUR)
  const poll = addMsg(study, 'u-aisha', '', 19 * HOUR, {
    type: 'POLL',
    poll: {
      question: 'Which evening works best?',
      options: [{ text: 'Wednesday', voters: new Set(['u-omar']) }, { text: 'Thursday', voters: new Set(['u-layla', 'u-yusuf']) }, { text: 'Friday', voters: new Set() }],
      multi: false, anonymous: false, quiz: false, correct: null, explanation: '', closed: false,
    },
  })
  const studyLast = addMsg(study, 'u-yusuf', 'Thursday gets my vote.', 18 * HOUR)
  study.lastReadMessageId = studyLast.id
  study.pinnedMessages = [poll.id]

  // 4. Group where I am a plain member, muted, with unread.
  const hadith = newConv({
    id: 'c-hadith', type: 'GROUP', title: 'Hadith research', description: 'Isnad analysis working group.', ownerId: 'u-omar',
    groupSettings: { slowModeSeconds: 0, onlyAdminsCanPost: false },
    members: [member('u-omar', 'OWNER'), member(ME), member('u-yusuf'), member('u-maryam')],
    mutedUntil: new Date(now() + 7 * DAY).toISOString(),
  })
  addMsg(hadith, 'u-maryam', 'Uploaded the chain comparison sheet.', 6 * HOUR)
  addMsg(hadith, 'u-yusuf', 'Great, will cross-check against the rijal notes.', 5 * HOUR)

  // 5. Archived DM.
  const archivedDm = newConv({ id: 'c-layla', type: 'DIRECT', members: [member(ME), member('u-layla')], archived: true })
  const layLast = addMsg(archivedDm, 'u-layla', 'Jazakallah khair for the reference.', 9 * DAY)
  archivedDm.lastReadMessageId = layLast.id

  // 6. Message request from a stranger (3 pre-acceptance messages max).
  const reqConv = newConv({ id: 'c-request', type: 'DIRECT', members: [member(ME, 'MEMBER', 'PENDING'), member('u-ibrahim')], requestId: 'rq-1' })
  const rq1 = addMsg(reqConv, 'u-ibrahim', 'Salam, I read your article on manuscript dating. May I ask a question?', 3 * HOUR)
  addMsg(reqConv, 'u-ibrahim', 'It is about the watermark dating method.', 2 * HOUR)
  requests.push({ id: 'rq-1', convId: reqConv.id, requesterId: 'u-ibrahim', status: 'PENDING', firstMessageId: rq1.id, messageCount: 2, createdAt: rq1.createdAt })

  // 7. Groups reachable only by invite token.
  newConv({
    id: 'c-open', type: 'GROUP', title: 'Open halaqa', description: 'Anyone with the link can join.', ownerId: 'u-omar',
    members: [member('u-omar', 'OWNER'), member('u-maryam')],
    invite: { token: 'demo-join-token', expiresAt: null, maxUses: null, useCount: 3, approval: false },
  })
  newConv({
    id: 'c-vetted', type: 'GROUP', title: 'Vetted reading room', description: 'Join requests are approved by an admin.', ownerId: 'u-aisha',
    members: [member('u-aisha', 'OWNER'), member('u-yusuf')],
    invite: { token: 'demo-approval-token', expiresAt: null, maxUses: 20, useCount: 7, approval: true },
  })

  /* ---------- views ---------- */

  const visible = (c: ConvRec) => !c.requestId
  const myMember = (c: ConvRec) => c.members.find(m => m.userId === ME)

  function reactionSummary(m: MsgRec): ChatReaction[] {
    const counts = new Map<string, { count: number; mine: boolean }>()
    for (const [uid, emoji] of m.reactions) {
      const e = counts.get(emoji) ?? { count: 0, mine: false }
      e.count += 1
      if (uid === ME) e.mine = true
      counts.set(emoji, e)
    }
    return [...counts].map(([emoji, v]) => ({ emoji, count: v.count, reactedByMe: v.mine }))
  }

  function pollView(p: PollRec | null): ChatPoll | null {
    if (!p) return null
    const total = new Set(p.options.flatMap(o => [...o.voters])).size
    const mine = p.options.flatMap((o, i) => (o.voters.has(ME) ? [i] : []))
    const revealed = p.closed || mine.length > 0
    return {
      question: p.question,
      options: p.options.map((o, i) => ({
        index: i, text: o.text, voterCount: o.voters.size,
        pct: total > 0 ? Math.round((o.voters.size / total) * 100) : 0, mine: o.voters.has(ME),
      })),
      allowsMultipleAnswers: p.multi, anonymous: p.anonymous, quiz: p.quiz,
      correctOptionIndex: revealed ? p.correct : null, explanation: revealed ? p.explanation : '',
      closed: p.closed, totalVoters: total, myVotes: mine, voted: mine.length > 0, revealed,
    }
  }

  function msgView(m: MsgRec): ChatMessage {
    const reply = m.replyToId ? convs.get(m.convId)?.messages.find(x => x.id === m.replyToId) : null
    return {
      id: m.id,
      conversationId: m.convId,
      senderId: m.senderId,
      sender: author(m.senderId),
      type: m.type,
      body: m.deleted ? '' : m.body,
      media: m.deleted ? [] : m.media,
      replyToId: m.replyToId,
      replyTo: reply
        ? { messageId: reply.id, senderId: reply.senderId, type: reply.type, snippet: reply.deleted ? '' : reply.body.slice(0, 80), deleted: reply.deleted }
        : null,
      forwardedFrom: m.forwardedFrom,
      mentions: m.mentions,
      reactions: reactionSummary(m),
      editedAt: m.editedAt,
      deleted: m.deleted,
      deletedBy: m.deletedBy,
      starred: starred.has(m.id),
      systemEvent: m.systemEvent,
      createdAt: m.createdAt,
      isSystem: m.type === 'SYSTEM' || !!m.systemEvent,
      time: timeAgo(m.createdAt),
      poll: pollView(m.poll),
      location: m.location ? { name: '', address: '', live: false, livePeriodSeconds: null, ...m.location } : null,
      contact: m.contact ? { firstName: '', lastName: '', userId: null, fullName: m.contact.phone || 'Contact', ...m.contact } : null,
    }
  }

  const visibleMsgs = (c: ConvRec) => c.messages.filter(m => !m.hiddenFor.has(ME))
  const lastMsg = (c: ConvRec) => visibleMsgs(c).at(-1) ?? null

  function unreadOf(c: ConvRec): number {
    return c.messages.filter(m => m.senderId !== ME && !m.deleted && !m.hiddenFor.has(ME) && gtId(m.id, c.lastReadMessageId)).length
  }

  function convView(c: ConvRec): ChatConversation {
    const isGroup = c.type === 'GROUP'
    const peerId = isGroup ? null : c.members.find(m => m.userId !== ME)?.userId ?? null
    const peer = peerId ? author(peerId) : null
    const last = lastMsg(c)
    const unread = unreadOf(c)
    const mine = myMember(c)
    const at = last?.createdAt ?? c.createdAt
    const preview = last
      ? (last.deleted ? 'This message was deleted' : c.disappearingSeconds ? '🕓 Disappearing message' : last.body || (last.media[0] ? `[${last.media[0].kind.toLowerCase()}]` : last.type === 'POLL' ? '📊 Poll' : ''))
      : ''
    return {
      id: c.id,
      type: c.type,
      isGroup,
      title: c.title,
      description: c.description,
      avatarUrl: null,
      avatarKey: null,
      ownerId: c.ownerId,
      memberCount: c.members.filter(m => m.status === 'ACTIVE' || m.status === 'RESTRICTED').length || (isGroup ? 0 : 2),
      lastMessageId: last?.id ?? null,
      lastMessageAt: last?.createdAt ?? null,
      lastMessagePreview: preview,
      settings: c.groupSettings,
      disappearingSeconds: c.disappearingSeconds,
      slowModeSeconds: c.groupSettings?.slowModeSeconds ?? 0,
      myRole: mine?.role ?? 'MEMBER',
      myStatus: mine?.status ?? 'ACTIVE',
      lastReadMessageId: c.lastReadMessageId,
      lastDeliveredMessageId: last?.id ?? null,
      unreadCount: unread,
      hasUnread: unread > 0 || c.markedUnread,
      markedUnread: c.markedUnread,
      peerLastReadMessageId: settings.readReceiptsEnabled ? c.peerLastReadMessageId : null,
      peerLastDeliveredMessageId: settings.readReceiptsEnabled ? c.peerLastReadMessageId : null,
      mutedUntil: c.mutedUntil,
      muted: !!c.mutedUntil && new Date(c.mutedUntil).getTime() > now(),
      pinned: c.pinned,
      archived: c.archived,
      peer,
      createdAt: c.createdAt,
      time: timeAgo(at),
      displayTitle: isGroup ? (c.title || 'Group') : (peer?.full || c.title || 'Conversation'),
      _author: isGroup ? null : peer,
    }
  }

  function memberView(m: MemberRec): ChatMember {
    const a = author(m.userId)
    return { userId: m.userId, username: user(m.userId)?.username ?? '', handle: a.handle, fullName: user(m.userId)?.fullName ?? a.full, role: m.role, status: m.status, joinedAt: m.joinedAt, _author: a }
  }

  function requestView(r: RequestRec): ChatMessageRequest {
    return {
      id: r.id, conversationId: r.convId, requesterId: r.requesterId, requester: author(r.requesterId), status: r.status,
      firstMessageId: r.firstMessageId, messageCount: r.messageCount, createdAt: r.createdAt, time: timeAgo(r.createdAt),
    }
  }

  function scheduledView(s: ScheduledRec): ChatScheduledMessage {
    return {
      id: s.id, conversationId: s.convId, type: s.type, body: s.body, media: s.media, replyToId: s.replyToId,
      scheduledAt: s.scheduledAt, status: s.status as ChatScheduledMessage['status'], pending: s.status === 'PENDING',
      sentMessageId: s.sentMessageId, createdAt: s.createdAt,
    }
  }

  /* ---------- lookups + guards ---------- */

  function conv(id: string): ConvRec {
    const c = convs.get(id)
    if (!c || !myMember(c)) fail(404, 'CONVERSATION_NOT_FOUND', 'That conversation is not available to you.')
    return c
  }
  function findMsg(messageId: string): { c: ConvRec; m: MsgRec } {
    for (const c of convs.values()) {
      if (!myMember(c)) continue
      const m = c.messages.find(x => x.id === messageId && !x.hiddenFor.has(ME))
      if (m) return { c, m }
    }
    return fail(404, 'MESSAGE_NOT_FOUND', 'That message is gone.')
  }
  const isAdmin = (c: ConvRec) => ['OWNER', 'ADMIN'].includes(myMember(c)?.role ?? '')
  function requireActive(c: ConvRec) {
    const mine = myMember(c)
    if (!mine || mine.status === 'LEFT' || mine.status === 'REMOVED') fail(403, 'NOT_A_MEMBER', 'You are no longer in this conversation.')
  }
  function requireAdmin(c: ConvRec) {
    if (!isAdmin(c)) fail(403, 'ADMINS_ONLY', 'Only admins can do that.')
  }

  function emit(evt: ChatStreamEvent) {
    const key = {
      'message.new': 'onMessage', 'message.edited': 'onEdited', 'message.deleted': 'onDeleted', 'message.updated': 'onUpdated', 'message.reaction': 'onReaction',
      'receipt.read': 'onRead', 'receipt.delivered': 'onDelivered', typing: 'onTyping', presence: 'onPresence',
      'conversation.updated': 'onConversation', 'member.changed': 'onMember', 'request.new': 'onRequest', 'poll.updated': 'onPoll',
    }[evt.type] as keyof ChatStreamHandlers
    for (const h of [...subscribers]) {
      try { (h[key] as ((e: any) => void) | undefined)?.(evt); h.onAny?.(evt) } catch { /* one bad consumer can't stop the rest */ }
    }
  }
  const touchConv = (c: ConvRec) => emit({ type: 'conversation.updated', conversationId: c.id, conversation: convView(c), memberChange: null })

  /* ---------- message creation ---------- */

  function sendInto(c: ConvRec, input: { clientNonce?: string; type?: string; body?: string; replyToId?: string | null; media?: ChatMedia[]; poll?: any; location?: any; contact?: any }): MsgRec {
    requireActive(c)
    const mine = myMember(c)!
    if (mine.status === 'RESTRICTED') fail(403, 'READ_ONLY', 'You are restricted from posting in this group.')
    if (c.type === 'GROUP' && c.groupSettings?.onlyAdminsCanPost && !isAdmin(c)) fail(403, 'ADMINS_ONLY', 'Only admins can post here.')
    const type = input.type || 'TEXT'
    const body = input.body ?? ''
    const media = input.media ?? []
    if (input.clientNonce) {
      const dup = c.messages.find(m => m.nonce === input.clientNonce)
      if (dup) return dup
    }
    if (body.length > 4000) fail(400, 'MESSAGE_TOO_LONG', 'Messages are limited to 4000 characters.')
    if (type === 'TEXT' && !body.trim() && !media.length) fail(400, 'VALIDATION_FAILED', 'A message needs some text or an attachment.')
    if (type === 'POLL' && !input.poll) fail(400, 'VALIDATION_FAILED', 'A poll message needs a poll.')
    if (type === 'LOCATION' && !input.location) fail(400, 'VALIDATION_FAILED', 'A location message needs a location.')
    if (type === 'CONTACT' && !input.contact) fail(400, 'VALIDATION_FAILED', 'A contact message needs a contact.')
    if (input.replyToId && !c.messages.some(m => m.id === input.replyToId)) fail(404, 'MESSAGE_NOT_FOUND', 'The message you replied to is gone.')
    const poll: PollRec | null = type === 'POLL' && input.poll
      ? {
          question: String(input.poll.question || ''),
          options: (input.poll.options || []).map((o: any) => ({ text: String(typeof o === 'string' ? o : o?.text ?? ''), voters: new Set<string>() })),
          multi: !!input.poll.allowsMultipleAnswers, anonymous: input.poll.anonymous !== false, quiz: !!input.poll.quiz,
          correct: input.poll.correctOptionIndex ?? null, explanation: input.poll.explanation || '', closed: false,
        }
      : null
    const m = addMsg(c, ME, body, 0, {
      type, media, replyToId: input.replyToId ?? null, poll,
      location: type === 'LOCATION' ? input.location : null, contact: type === 'CONTACT' ? input.contact : null,
      nonce: input.clientNonce ?? null,
    })
    c.draft = null
    c.markedUnread = false
    c.lastReadMessageId = m.id
    c.archived = false
    emit({ type: 'message.new', conversationId: c.id, message: msgView(m) })
    touchConv(c)
    return m
  }

  /* ---------- the gateway ---------- */

  const gateway: ChatGateway = {
    conversations: {
      async list({ page = 0, size = 30 } = {}) {
        const rows = [...convs.values()].filter(c => visible(c) && !!myMember(c) && !c.archived)
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(lastMsg(b)?.createdAt ?? b.createdAt) - Date.parse(lastMsg(a)?.createdAt ?? a.createdAt))
        return paged(rows.map(convView), page, size)
      },
      async archived({ page = 0, size = 30 } = {}) {
        const rows = [...convs.values()].filter(c => visible(c) && !!myMember(c) && c.archived)
        return paged(rows.map(convView), page, size)
      },
      async create(body) {
        if (body?.type === 'GROUP') {
          if (!String(body.title || '').trim()) fail(400, 'VALIDATION_FAILED', 'A group needs a title.')
          const ids: string[] = [...new Set<string>(body.memberIds || [])].filter(id => id !== ME)
          for (const id of ids) if (!user(id)) fail(404, 'USER_NOT_FOUND', 'One of the members does not exist.')
          const c = newConv({
            id: `c-g${++idSeq}`, type: 'GROUP', title: String(body.title).trim(), description: body.description || '', ownerId: ME,
            groupSettings: { slowModeSeconds: 0, onlyAdminsCanPost: false },
            members: [member(ME, 'OWNER'), ...ids.map(id => member(id))],
          })
          addMsg(c, ME, '', 0, { type: 'SYSTEM', systemEvent: { type: 'GROUP_CREATED', actorId: ME } })
          return convView(c)
        }
        const recipient = body?.recipientId as string | undefined
        if (!recipient || recipient === ME) fail(400, 'VALIDATION_FAILED', 'Pick someone to message.')
        if (!user(recipient)) fail(404, 'USER_NOT_FOUND', 'That account does not exist.')
        const existing = [...convs.values()].find(c => c.type === 'DIRECT' && !c.requestId && c.members.some(m => m.userId === recipient))
        if (existing) { existing.archived = false; return convView(existing) }
        const c = newConv({ id: `c-d${++idSeq}`, type: 'DIRECT', members: [member(ME), member(recipient)] })
        return convView(c)
      },
      createDirect(recipientId) { return gateway.conversations.create({ type: 'DIRECT', recipientId }) },
      createGroup({ title, description, memberIds = [], avatarKey } = {}) {
        return gateway.conversations.create({ type: 'GROUP', title, memberIds, description: description || undefined, avatarKey: avatarKey || undefined })
      },
      async get(id) { return convView(conv(id)) },
      async update(id, body) {
        const c = conv(id)
        if (c.type === 'GROUP') requireAdmin(c)
        if (body?.title != null) c.title = String(body.title)
        if (body?.description != null) c.description = String(body.description)
        if (body?.settings) c.groupSettings = { ...(c.groupSettings || {}), ...body.settings }
        touchConv(c)
        return convView(c)
      },
      async remove(id) {
        const c = conv(id)
        if (c.type === 'GROUP' && c.ownerId === ME) { convs.delete(id); return }
        // Per-user clear + hide for DMs and non-owner groups.
        for (const m of c.messages) m.hiddenFor.add(ME)
        c.members = c.members.filter(m => m.userId !== ME)
      },
      async read(id, lastReadMessageId) {
        const c = conv(id)
        const upto = lastReadMessageId ?? lastMsg(c)?.id ?? null
        c.lastReadMessageId = maxId(c.lastReadMessageId, upto)
        c.markedUnread = false
        emit({ type: 'receipt.read', conversationId: id, userId: ME, lastReadMessageId: c.lastReadMessageId })
      },
      async unread(id) { conv(id).markedUnread = true },
      async mute(id, mutedUntil) { conv(id).mutedUntil = mutedUntil ?? null },
      async pin(id, pinned) { conv(id).pinned = !!pinned },
      async archive(id, archived) { conv(id).archived = !!archived },
      async disappearing(id, seconds) {
        const c = conv(id)
        if (c.type === 'GROUP') requireAdmin(c)
        c.disappearingSeconds = Math.max(0, Number(seconds) || 0)
        touchConv(c)
      },
    },

    messages: {
      async page(convId, { cursor, limit = 40 } = {}) {
        const c = conv(convId)
        const n = clamp(limit, 40)
        const desc = visibleMsgs(c).slice().sort((a, b) => cmpId(b.id, a.id))
        const from = cursor ? desc.findIndex(m => cmpId(m.id, cursor) < 0) : 0
        const slice = from < 0 ? [] : desc.slice(from, from + n)
        const hasMore = from >= 0 && from + n < desc.length
        return { items: slice.map(msgView), nextCursor: hasMore ? slice.at(-1)!.id : null, hasMore }
      },
      async sync(convId, afterId, limit = 100) {
        const c = conv(convId)
        return visibleMsgs(c).filter(m => !afterId || gtId(m.id, afterId)).slice(0, clamp(limit, 100)).map(msgView)
      },
      /* The mock has no numbering: answer like an older server, so the thread uses the id sync above. */
      async afterSeq() {
        throw Object.assign(new Error('after-seq is not in the mock'), { status: 404 })
      },
      async search(convId, q, limit = 30) {
        const c = conv(convId)
        const needle = String(q || '').trim().toLowerCase()
        if (!needle) return []
        return visibleMsgs(c).filter(m => !m.deleted && m.body.toLowerCase().includes(needle)).slice(-clamp(limit, 30)).reverse().map(msgView)
      },
      async send(convId, input = {}) {
        const c = conv(convId)
        return msgView(sendInto(c, { ...input, media: (input.media as ChatMedia[] | undefined) ?? [] }))
      },
      async sendFiles(convId, { clientNonce, body, files = [], replyToId } = {}) {
        const c = conv(convId)
        if (!files.length) fail(400, 'VALIDATION_FAILED', 'Attach at least one file.')
        const media: ChatMedia[] = files.map((f: any, i: number) => {
          const mime = String(f?.type || f?.mime || 'application/octet-stream')
          const kind = mime.startsWith('image/') ? 'IMAGE' : mime.startsWith('video/') ? 'VIDEO' : mime.startsWith('audio/') ? 'VOICE' : 'FILE'
          return {
            kind, storageKey: `mock/${c.id}/${i}`, url: f?.uri ?? null, thumbnailKey: null, thumbnailUrl: kind === 'IMAGE' ? f?.uri ?? null : null,
            mime, bytes: f?.size ?? 0, width: null, height: null, durationMs: null, waveform: null, fileName: f?.name ?? `file-${i}`, altText: '',
          } as ChatMedia
        })
        const type = media.length === 1 ? media[0].kind : 'FILE'
        return msgView(sendInto(c, { clientNonce, type: type === 'VOICE' ? 'VOICE' : type, body, replyToId, media }))
      },
      async get(messageId) { return msgView(findMsg(messageId).m) },
      async edit(messageId, body) {
        const { c, m } = findMsg(messageId)
        if (m.senderId !== ME) fail(403, 'ACCESS_FORBIDDEN', 'You can only edit your own messages.')
        if (m.deleted) fail(404, 'MESSAGE_NOT_FOUND', 'That message is gone.')
        if (!String(body || '').trim()) fail(400, 'VALIDATION_FAILED', 'A message needs some text.')
        m.body = body
        m.editedAt = iso()
        emit({ type: 'message.edited', conversationId: c.id, messageId: m.id, body, editedAt: m.editedAt })
        return msgView(m)
      },
      async remove(messageId, scope = 'everyone') {
        const { c, m } = findMsg(messageId)
        if (scope === 'me') { m.hiddenFor.add(ME); return }
        if (m.senderId !== ME && !(c.type === 'GROUP' && isAdmin(c))) fail(403, 'ACCESS_FORBIDDEN', 'You can only delete your own messages.')
        m.deleted = true
        m.deletedBy = ME
        starred.delete(m.id)
        c.pinnedMessages = c.pinnedMessages.filter(id => id !== m.id)
        emit({ type: 'message.deleted', conversationId: c.id, messageId: m.id, userId: ME })
      },
      async forward(messageId, targetConversationId, clientNonce) {
        const { m: src } = findMsg(messageId)
        if (src.deleted) fail(404, 'MESSAGE_NOT_FOUND', 'That message is gone.')
        const target = conv(targetConversationId)
        const sent = sendInto(target, { clientNonce, type: src.type === 'SYSTEM' ? 'TEXT' : src.type, body: src.body, media: src.media })
        sent.forwardedFrom = { messageId: src.id, senderId: src.senderId }
        return msgView(sent)
      },
      async delivered(messageId) { findMsg(messageId) },
      async react(messageId, emoji) {
        const { c, m } = findMsg(messageId)
        if (c.groupSettings?.reactionsDisabled) fail(403, 'REACTIONS_DISABLED', 'Reactions are turned off here.')
        if (!emoji) fail(400, 'VALIDATION_FAILED', 'Pick an emoji.')
        m.reactions.set(ME, emoji)
        emit({ type: 'message.reaction', conversationId: c.id, messageId: m.id, userId: ME, emoji, added: true })
        return reactionSummary(m)
      },
      async unreact(messageId) {
        const { c, m } = findMsg(messageId)
        const emoji = m.reactions.get(ME)
        m.reactions.delete(ME)
        if (emoji) emit({ type: 'message.reaction', conversationId: c.id, messageId: m.id, userId: ME, emoji, added: false })
        return reactionSummary(m)
      },
      async reactions(messageId) { return reactionSummary(findMsg(messageId).m) },
      async pin(convId, messageId) {
        const c = conv(convId)
        if (c.type === 'GROUP') requireAdmin(c)
        if (!c.messages.some(m => m.id === messageId)) fail(404, 'MESSAGE_NOT_FOUND', 'That message is gone.')
        if (!c.pinnedMessages.includes(messageId)) c.pinnedMessages.push(messageId)
      },
      async unpin(convId, messageId) {
        const c = conv(convId)
        if (c.type === 'GROUP') requireAdmin(c)
        c.pinnedMessages = c.pinnedMessages.filter(id => id !== messageId)
      },
      async pinned(convId) {
        const c = conv(convId)
        return c.pinnedMessages.map(id => c.messages.find(m => m.id === id)).filter((m): m is MsgRec => !!m && !m.deleted).map(msgView)
      },
      async star(messageId) { findMsg(messageId); starred.add(messageId) },
      async unstar(messageId) { starred.delete(messageId) },
      async starred({ page = 0, size = 30 } = {}) {
        const all = [...convs.values()].filter(c => !!myMember(c)).flatMap(c => c.messages)
          .filter(m => starred.has(m.id) && !m.deleted && !m.hiddenFor.has(ME)).sort((a, b) => cmpId(b.id, a.id))
        return all.slice(page * size, page * size + size).map(msgView)
      },
      async seenBy(messageId) {
        const { c, m } = findMsg(messageId)
        if (!settings.readReceiptsEnabled || c.type !== 'GROUP') return []
        return c.members.filter(x => x.userId !== m.senderId && x.userId !== ME).slice(0, 2).map(x => {
          const a = author(x.userId)
          return { userId: x.userId, username: user(x.userId)?.username ?? '', handle: a.handle, fullName: user(x.userId)?.fullName ?? a.full, _author: a }
        })
      },
      async media(convId, { kind, before, limit = 40 } = {}) {
        const c = conv(convId)
        return visibleMsgs(c).filter(m => !m.deleted && m.media.length && (!kind || m.media.some(x => x.kind === kind)) && (!before || cmpId(m.id, before) < 0))
          .sort((a, b) => cmpId(b.id, a.id)).slice(0, clamp(limit, 40)).map(msgView)
      },
      async vote(messageId, optionIndexes) {
        const { c, m } = findMsg(messageId)
        const p = m.poll
        if (!p) fail(400, 'VALIDATION_FAILED', 'That message has no poll.')
        if (p.closed) fail(409, 'POLL_CLOSED', 'This poll is closed.')
        const idx = (Array.isArray(optionIndexes) ? optionIndexes : [optionIndexes]).map(Number)
        if (!idx.length || idx.some(i => !p.options[i])) fail(400, 'VALIDATION_FAILED', 'Pick a valid option.')
        if (idx.length > 1 && !p.multi) fail(400, 'VALIDATION_FAILED', 'This poll allows one answer.')
        if (p.quiz && p.options.some(o => o.voters.has(ME))) fail(409, 'POLL_ALREADY_VOTED', 'Quiz answers are final.')
        for (const o of p.options) o.voters.delete(ME)
        for (const i of idx) p.options[i].voters.add(ME)
        emit({ type: 'poll.updated', conversationId: c.id, messageId: m.id, poll: pollView(p) })
        return pollView(p)
      },
      async retractVote(messageId) {
        const { c, m } = findMsg(messageId)
        const p = m.poll
        if (!p) fail(400, 'VALIDATION_FAILED', 'That message has no poll.')
        if (p.quiz) fail(400, 'VALIDATION_FAILED', 'Quiz answers are final.')
        if (p.closed) fail(409, 'POLL_CLOSED', 'This poll is closed.')
        for (const o of p.options) o.voters.delete(ME)
        emit({ type: 'poll.updated', conversationId: c.id, messageId: m.id, poll: pollView(p) })
        return pollView(p)
      },
      async closePoll(messageId) {
        const { c, m } = findMsg(messageId)
        if (!m.poll) fail(400, 'VALIDATION_FAILED', 'That message has no poll.')
        if (m.senderId !== ME && !isAdmin(c)) fail(403, 'ADMINS_ONLY', 'Only the author or an admin can close a poll.')
        m.poll.closed = true
        emit({ type: 'poll.updated', conversationId: c.id, messageId: m.id, poll: pollView(m.poll) })
        return pollView(m.poll)
      },
    },

    drafts: {
      async get(convId) { return conv(convId).draft },
      async save(convId, { body, media, replyToId } = {}) {
        const c = conv(convId)
        const m = (media ?? []) as ChatMedia[]
        c.draft = { conversationId: c.id, body: body || '', media: m, replyToId: replyToId ?? null, updatedAt: iso(), empty: !body && !m.length }
        return c.draft
      },
      async discard(convId) { conv(convId).draft = null },
    },

    scheduled: {
      async create(convId, { scheduledAt, clientNonce, type = 'TEXT', body, replyToId, media } = {}) {
        const c = conv(convId)
        requireActive(c)
        if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) fail(400, 'VALIDATION_FAILED', 'Pick a time to send.')
        if (Date.parse(scheduledAt) <= now()) fail(400, 'SCHEDULE_IN_PAST', 'Pick a time in the future.')
        if (!String(body || '').trim() && !(media || []).length) fail(400, 'VALIDATION_FAILED', 'A message needs some text or an attachment.')
        if (clientNonce) {
          const dup = scheduled.find(s => s.id === `sc-${clientNonce}`)
          if (dup) return scheduledView(dup)
        }
        const s: ScheduledRec = {
          id: clientNonce ? `sc-${clientNonce}` : `sc-${++idSeq}`, convId, type, body: body || '', media: (media || []) as ChatMedia[],
          replyToId: replyToId ?? null, scheduledAt, status: 'PENDING', sentMessageId: null, createdAt: iso(),
        }
        scheduled.push(s)
        return scheduledView(s)
      },
      async list(convId) {
        conv(convId)
        return scheduled.filter(s => s.convId === convId && s.status === 'PENDING').sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)).map(scheduledView)
      },
      async cancel(scheduledId) {
        const s = scheduled.find(x => x.id === scheduledId && x.status === 'PENDING')
        if (!s) fail(404, 'SCHEDULED_NOT_FOUND', 'That scheduled message is gone.')
        s.status = 'CANCELLED'
      },
    },

    settings: {
      async get() { return { ...settings } },
      async update(patch = {}) { settings = { ...settings, ...patch }; return { ...settings } },
    },

    members: {
      async list(convId, { page = 0, size = 30 } = {}) {
        const c = conv(convId)
        return paged(c.members.filter(m => m.status !== 'LEFT' && m.status !== 'REMOVED').map(memberView), page, size)
      },
      async add(convId, userIds) {
        const c = conv(convId)
        if (c.type !== 'GROUP') fail(400, 'VALIDATION_FAILED', 'Members can only be added to groups.')
        requireAdmin(c)
        for (const id of userIds || []) {
          if (!user(id)) fail(404, 'USER_NOT_FOUND', 'One of those accounts does not exist.')
          const existing = c.members.find(m => m.userId === id)
          if (existing) { existing.status = 'ACTIVE'; continue }
          c.members.push(member(id))
          emit({ type: 'member.changed', conversationId: c.id, userId: id, memberChange: 'ADDED', role: 'MEMBER' })
        }
        touchConv(c)
      },
      async remove(convId, userId) {
        const c = conv(convId)
        requireAdmin(c)
        const target = c.members.find(m => m.userId === userId)
        if (!target) fail(404, 'MEMBER_NOT_FOUND', 'That person is not in this group.')
        if (target.role === 'OWNER' || (target.role === 'ADMIN' && c.ownerId !== ME)) fail(403, 'CANNOT_ACT_ON_ADMIN', 'You cannot do that to an admin.')
        c.members = c.members.filter(m => m.userId !== userId)
        emit({ type: 'member.changed', conversationId: c.id, userId, memberChange: 'REMOVED', role: null })
        touchConv(c)
      },
      async setRole(convId, userId, role) {
        const c = conv(convId)
        if (c.ownerId !== ME) fail(403, 'NOT_OWNER', 'Only the owner can do that.')
        const target = c.members.find(m => m.userId === userId)
        if (!target) fail(404, 'MEMBER_NOT_FOUND', 'That person is not in this group.')
        if (target.role === 'OWNER') fail(403, 'CANNOT_ACT_ON_ADMIN', 'You cannot do that to the owner.')
        target.role = role
        emit({ type: 'member.changed', conversationId: c.id, userId, memberChange: 'ROLE_CHANGED', role })
      },
      async restrict(convId, userId, restricted) {
        const c = conv(convId)
        requireAdmin(c)
        const target = c.members.find(m => m.userId === userId)
        if (!target) fail(404, 'MEMBER_NOT_FOUND', 'That person is not in this group.')
        if (target.role !== 'MEMBER') fail(403, 'CANNOT_ACT_ON_ADMIN', 'You cannot do that to an admin.')
        target.status = restricted ? 'RESTRICTED' : 'ACTIVE'
      },
      async leave(convId) {
        const c = conv(convId)
        if (c.type !== 'GROUP') fail(400, 'VALIDATION_FAILED', 'You cannot leave a direct conversation.')
        if (c.ownerId === ME) fail(409, 'OWNER_MUST_TRANSFER', 'Transfer ownership before leaving.')
        c.members = c.members.filter(m => m.userId !== ME)
      },
      async transferOwner(convId, newOwnerId) {
        const c = conv(convId)
        if (c.ownerId !== ME) fail(403, 'NOT_OWNER', 'Only the owner can do that.')
        const target = c.members.find(m => m.userId === newOwnerId)
        if (!target) fail(404, 'MEMBER_NOT_FOUND', 'That person is not in this group.')
        target.role = 'OWNER'
        myMember(c)!.role = 'ADMIN'
        c.ownerId = newOwnerId
        touchConv(c)
      },
      async createInvite(convId, { expiresInHours, maxUses } = {}): Promise<ChatInviteLink> {
        const c = conv(convId)
        if (c.type !== 'GROUP') fail(400, 'VALIDATION_FAILED', 'Only groups have invite links.')
        requireAdmin(c)
        const expiresAt = expiresInHours ? new Date(now() + expiresInHours * HOUR).toISOString() : null
        c.invite = { token: `inv-${c.id}-${++idSeq}`, expiresAt, maxUses: maxUses ?? null, useCount: 0, approval: false }
        return { conversationId: c.id, token: c.invite.token, expiresAt, maxUses: c.invite.maxUses, useCount: 0 }
      },
      async revokeInvite(convId) {
        const c = conv(convId)
        requireAdmin(c)
        c.invite = null
      },
      async join(token) {
        const c = [...convs.values()].find(x => x.invite?.token === token)
        const inv = c?.invite
        if (!c || !inv) fail(404, 'INVITE_NOT_FOUND', 'This invite link has expired.')
        if (inv.expiresAt && Date.parse(inv.expiresAt) <= now()) fail(410, 'INVITE_INVALID', 'That invite link is no longer valid.')
        if (inv.maxUses != null && inv.useCount >= inv.maxUses) fail(410, 'INVITE_INVALID', 'That invite link is no longer valid.')
        if (myMember(c)) return { status: 'JOINED', pending: false, conversation: convView(c) }
        inv.useCount += 1
        if (inv.approval) return { status: 'PENDING_APPROVAL', pending: true, conversation: null }
        c.members.push(member(ME))
        return { status: 'JOINED', pending: false, conversation: convView(c) }
      },
    },

    requests: {
      async list({ status = 'PENDING', page = 0, size = 20 } = {}) {
        return paged(requests.filter(r => r.status === status).map(requestView), page, size)
      },
      async count() { return requests.filter(r => r.status === 'PENDING').length },
      async accept(id) {
        const r = requests.find(x => x.id === id && x.status === 'PENDING')
        if (!r) fail(404, 'REQUEST_NOT_FOUND', 'That request is gone.')
        r.status = 'ACCEPTED'
        const c = convs.get(r.convId)
        if (c) { c.requestId = null; const mine = myMember(c); if (mine) mine.status = 'ACTIVE' }
        emit({ type: 'request.new', conversationId: r.convId, request: requestView(r) })
      },
      async decline(id) {
        const r = requests.find(x => x.id === id && x.status === 'PENDING')
        if (!r) fail(404, 'REQUEST_NOT_FOUND', 'That request is gone.')
        r.status = 'DECLINED'
      },
      async block(id) {
        const r = requests.find(x => x.id === id && x.status === 'PENDING')
        if (!r) fail(404, 'REQUEST_NOT_FOUND', 'That request is gone.')
        r.status = 'BLOCKED'
      },
    },

    async presence(userIds) {
      const ids = (Array.isArray(userIds) ? userIds : [userIds]).filter((x): x is string => !!x)
      if (!ids.length) return []
      return ids.map(id => presenceRows.get(id) ?? { userId: id, status: 'offline', lastSeenEpochMs: null })
    },
    async typing(convId) { conv(convId) },
    async unreadCount() {
      return [...convs.values()].filter(c => visible(c) && !!myMember(c) && !c.archived && !(c.mutedUntil && Date.parse(c.mutedUntil) > now()))
        .reduce((n, c) => n + unreadOf(c), 0)
    },
    async searchAll(q, limit = 30) {
      const needle = String(q || '').trim().toLowerCase()
      if (!needle) return []
      return [...convs.values()].filter(c => visible(c) && !!myMember(c)).flatMap(c => visibleMsgs(c))
        .filter(m => !m.deleted && m.body.toLowerCase().includes(needle)).sort((a, b) => cmpId(b.id, a.id)).slice(0, clamp(limit, 30)).map(msgView)
    },
    newNonce() { return `mock-nonce-${now().toString(36)}-${++idSeq}` },

    stream(handlers = {}) {
      subscribers.add(handlers)
      const t = setTimeout(() => handlers.onConnected?.({ mock: true }), 0)
      return () => { clearTimeout(t); subscribers.delete(handlers) }
    },
  }

  return gateway
}

export function createMockGateways(opts: ChatMockOptions = {}): Partial<Gateways> {
  return { chat: createChatMock(opts) }
}
