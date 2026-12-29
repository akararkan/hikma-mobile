/* =========================================================
   HTTP driver for the chat v2 surface (types/chatPlus.ts).
   Endpoints verified against the backend controllers
   (ChatAttachmentController, LiveLocation…, GroupController,
   GroupReportController). Message ids stay exact decimal
   STRINGS — the http layer quotes 18-digit ids at parse time.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import type { ChatPlusGateway } from '../types/chatPlus'

const P = '/api/v1'

export const chatPlus: ChatPlusGateway = {
  attachments: {
    declare: body => http.post(`${P}/chat/uploads`, body),
    complete: id => http.post(`${P}/chat/uploads/${id}/complete`, {}),
    get: id => http.get(`${P}/chat/attachments/${id}`),
    retry: id => http.post(`${P}/chat/uploads/${id}/retry`, {}),
    cancel: id => http.del(`${P}/chat/uploads/${id}`),
    url: id => http.get(`${P}/chat/attachments/${id}/url`),
    urlForKey: (conversationId, key) =>
      http.get(`${P}/chat/conversations/${conversationId}/attachments/url`, { key }),
    heard: id => http.post(`${P}/chat/attachments/${id}/heard`, {}).then(() => undefined).catch(() => undefined),
    openViewOnce: id => http.post(`${P}/chat/attachments/${id}/view-once/open`, {}),
  },

  extras: {
    saved: () => http.get(`${P}/chat/saved`),
    drafts: (limit = 100) => http.get(`${P}/chat/drafts`, { limit }).then((r: any) => r || []),
    scheduled: () => http.get(`${P}/chat/scheduled`).then((r: any) => r || []),
  },

  events: {
    list: (cid, o = {}) => http.get(`${P}/conversations/${cid}/events`, { past: o.past ? true : undefined, limit: o.limit ?? 50 })
      .then((r: any) => r || []),
    get: (cid, eid) => http.get(`${P}/conversations/${cid}/events/${eid}`),
    create: (cid, body) => http.post(`${P}/conversations/${cid}/events`, body),
    update: (cid, eid, body) => http.patch(`${P}/conversations/${cid}/events/${eid}`, body),
    cancel: (cid, eid) => http.post(`${P}/conversations/${cid}/events/${eid}/cancel`, {}).then(() => undefined),
    rsvp: (cid, eid, response) => http.put(`${P}/conversations/${cid}/events/${eid}/rsvp`, { response }),
  },

  locations: {
    sendStatic: (cid, body) => http.post(`${P}/chat/conversations/${cid}/locations`, body),
    startLive: (cid, body) => http.post(`${P}/chat/conversations/${cid}/live-locations`, body),
    update: (sid, body) => http.put(`${P}/chat/live-locations/${sid}`, body),
    extend: (sid, durationSeconds) => http.post(`${P}/chat/live-locations/${sid}/extend`, { durationSeconds }),
    stop: sid => http.del(`${P}/chat/live-locations/${sid}`),
    stopAll: () => http.post(`${P}/chat/live-locations/stop-all`, {}),
    permissionLost: () => http.post(`${P}/chat/live-locations/permission-lost`, {}),
    active: () => http.get(`${P}/chat/live-locations/active`),
    get: sid => http.get(`${P}/chat/live-locations/${sid}`),
  },

  links: {
    /** 204 (no body) means "nothing to show": a message request, previews off, or an unreadable page. */
    preview: (cid, url) => http.post(`${P}/chat/link-preview`, { conversationId: cid, url }).then(r => r || null),
  },

  prefs: {
    get: () => http.get(`${P}/chat/settings`),
    update: patch => http.put(`${P}/chat/settings`, patch),
  },

  groups: {
    settings: cid => http.get(`${P}/conversations/${cid}/group/settings`),
    updateSettings: (cid, patch) => http.patch(`${P}/conversations/${cid}/group/settings`, patch),
    audit: (cid, o = {}) => http.get(`${P}/conversations/${cid}/group/audit`, { beforeId: o.beforeId, limit: o.limit ?? 50 }),
    searchMembers: (cid, o) =>
      http.get(`${P}/conversations/${cid}/members/search`, { q: o.q || undefined, lang: o.lang, limit: o.limit ?? 30, offset: o.offset ?? 0 }),
    addMembers: (cid, userIds) => http.post(`${P}/conversations/${cid}/members`, { userIds }),
    remove: (cid, uid, o = {}) =>
      http.del(`${P}/conversations/${cid}/members/${uid}`, { query: { ban: o.ban ? true : undefined, reason: o.reason } }),
    leave: (cid, o = {}) =>
      http.post(`${P}/conversations/${cid}/leave?${new URLSearchParams({
        ...(o.quiet ? { quiet: 'true' } : {}), ...(o.successorId ? { successorId: o.successorId } : {}),
      }).toString()}`, {}),
    bans: cid => http.get(`${P}/conversations/${cid}/group/bans`),
    unban: (cid, uid) => http.del(`${P}/conversations/${cid}/group/bans/${uid}`),
    invitePreview: token => http.get(`${P}/group-invites/preview`, { token }),
    createInviteLink: (cid, o = {}) => http.post(`${P}/conversations/${cid}/invite-link`, o),
    addInviteLink: (cid, o = {}) => http.post(`${P}/conversations/${cid}/invite-links`, o),
    joinRequests: cid => http.get(`${P}/conversations/${cid}/join-requests`),
    approve: (cid, uid) => http.post(`${P}/conversations/${cid}/join-requests/${uid}/approve`, {}),
    decline: (cid, uid) => http.post(`${P}/conversations/${cid}/join-requests/${uid}/decline`, {}),
    withdrawRequest: cid => http.del(`${P}/conversations/${cid}/join-requests/me`),
    invitations: () => http.get(`${P}/group-invitations`),
    acceptInvitation: cid => http.post(`${P}/group-invitations/${cid}/accept`, {}),
    declineInvitation: cid => http.post(`${P}/group-invitations/${cid}/decline`, {}),
    notificationPrefs: (cid, body) => http.put(`${P}/conversations/${cid}/notification-preferences`, body),
    counters: cid => http.get(`${P}/conversations/${cid}/counters`),
    gallery: (cid, tab, o = {}) =>
      http.get(`${P}/conversations/${cid}/gallery`, { tab, cursor: o.cursor || undefined, limit: o.limit ?? 30 }),
    messageInfo: mid => http.get(`${P}/messages/${mid}/info`),
    pollVoters: mid => http.get(`${P}/messages/${mid}/poll/voters`),
    forwardMany: (mid, targetConversationIds, clientNonce) =>
      http.post(`${P}/messages/${mid}/forward-many`, { targetConversationIds, clientNonce }),
    pin: (cid, mid, expiryHours) =>
      http.post(`${P}/conversations/${cid}/messages/${mid}/pin${expiryHours ? `?expiryHours=${expiryHours}` : ''}`, {}),
    strings: lang => http.get(`${P}/chat/i18n/groups`, { lang }),
  },

  reports: {
    message: (mid, body) => http.post(`${P}/chat/messages/${mid}/report`, body),
    conversation: (cid, body) => http.post(`${P}/chat/conversations/${cid}/report`, body),
    member: (cid, uid, body) => http.post(`${P}/chat/conversations/${cid}/members/${uid}/report`, body),
  },
}
