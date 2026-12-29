/* =========================================================
   Share permission matrix (brief §10.1) — pure.

   THE SERVER decides what is offered (`GET /share/options`); this table is
   (a) the offline / older-server fallback and (b) the executable spec the
   server's answers are tested against. Rules (§10.2):

     · only APPROVED content can be shared — pending/rejected: nothing, for anyone;
     · friends-only content: send in chat to people who can see it, nothing else
       (a link would not open for others);
     · the owner can switch sharing off per post — others then get an explanation;
     · stories are never shared outside chats; someone else's story only if the owner allows;
     · QR codes are Phase 3 (§25 #13): off unless the flag is on.
   ========================================================= */

/* QUESTION (a Q&A question) is not in the backend's share contract (§5: POST|REEL|STORY|PROFILE|TAG): it is handled locally —
   public-post rules, the question's own short link, one TEXT message per chat (shareApi.ts). */
export type ShareContentType = 'POST' | 'REEL' | 'STORY' | 'PROFILE' | 'TAG' | 'MESSAGE' | 'QUESTION'
export type ShareVisibility = 'PUBLIC' | 'FRIENDS' | 'PRIVATE'
export type ShareModeration = 'APPROVED' | 'PENDING' | 'REJECTED'

export interface ShareSubject {
  type: ShareContentType
  visibility: ShareVisibility
  moderation: ShareModeration
  /** The viewer owns this item. */
  mine: boolean
  /** Owner's "Allow sharing" setting (default on for public posts, §25 #11). */
  sharingAllowed: boolean
  /** Owner's "reshare to story" setting (§25 #12: on, owner can disable). */
  allowAddToStory: boolean
  /** Owner's "allow saving" setting. */
  allowSave: boolean
  /** Someone else's story: the owner allows it to be sent. */
  storyAllowsSend: boolean
}

export const DEFAULT_SUBJECT: Omit<ShareSubject, 'type'> = {
  visibility: 'PUBLIC', moderation: 'APPROVED', mine: false,
  sharingAllowed: true, allowAddToStory: true, allowSave: false, storyAllowsSend: false,
}

export type ShareBlockReason = 'NOT_APPROVED' | 'SHARING_OFF' | 'PRIVATE' | 'STORY_NOT_ALLOWED' | 'FORWARD_ONLY' | null

export interface ShareActions {
  chat: boolean
  story: boolean
  copyLink: boolean
  system: boolean
  qr: boolean
  save: boolean
  /** Why everything is off (drives the explanation text), or null. */
  reason: ShareBlockReason
  /** Chat recipients are limited to people who can see the item (friends-only). */
  recipientsMustSeeIt: boolean
  /** Server-provided recipient cap (contract §5.1 `maxRecipients`); the default is 10. */
  maxRecipients?: number
}

const NONE: ShareActions = { chat: false, story: false, copyLink: false, system: false, qr: false, save: false, reason: null, recipientsMustSeeIt: false }

export function shareActions(s: ShareSubject, opts: { qrEnabled?: boolean } = {}): ShareActions {
  const qrOn = opts.qrEnabled === true
  if (s.type === 'MESSAGE') return { ...NONE, reason: 'FORWARD_ONLY' }                       // forwarding has its own flow (§18.5)
  if (s.moderation !== 'APPROVED') return { ...NONE, reason: 'NOT_APPROVED' }                // pending / rejected: nobody
  if (s.visibility === 'PRIVATE' && !s.mine) return { ...NONE, reason: 'PRIVATE' }

  if (s.type === 'STORY') {
    if (s.mine) return { ...NONE, chat: true }                                               // own story → chats only
    return s.storyAllowsSend ? { ...NONE, chat: true } : { ...NONE, reason: 'STORY_NOT_ALLOWED' }
  }

  if (!s.mine && !s.sharingAllowed) return { ...NONE, reason: 'SHARING_OFF' }

  if (s.type === 'POST' || s.type === 'REEL' || s.type === 'QUESTION') {
    if (s.visibility === 'FRIENDS') return { ...NONE, chat: true, recipientsMustSeeIt: true } // no link would open for others
    return {
      chat: true,
      story: s.allowAddToStory,
      copyLink: true,
      system: true,
      qr: qrOn,
      save: s.allowSave,
      reason: null,
      recipientsMustSeeIt: false,
    }
  }
  if (s.type === 'PROFILE') return { ...NONE, chat: true, copyLink: true, system: true, qr: qrOn }
  if (s.type === 'TAG') return { ...NONE, chat: true, copyLink: true, system: true }
  return NONE
}

export const anyShareAction = (a: ShareActions): boolean => a.chat || a.story || a.copyLink || a.system || a.qr || a.save
