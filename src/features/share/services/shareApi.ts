/* =========================================================
   Share gateway — the HTTP implementation of the brief's §13.2 API:

     GET  /api/v1/share/options?type=&id=       which actions are allowed (the client never guesses)
     GET  /api/v1/share/suggestions?type=&id=   ordered recipients
     POST /api/v1/share/send                    send to chats (idempotency key required)
     POST /api/v1/share/link                    get-or-create the short link
     GET  /api/v1/links/{token}                 resolve a link for THIS viewer
     POST /api/v1/share/events                  analytics (best effort)

   Older servers answer 404 for the new routes: `options` then falls back to the
   local matrix (shareOptions.ts), `link` to the legacy short-link endpoint, and
   `send` to one TEXT message per chat carrying the link (shareLinks grammar) —
   so the sheet works against both generations. Mock mode returns fixtures.
   ========================================================= */
import { http, isNotFound } from '@/shared/api'
import { mockEnabled } from '@/shared/api/mockFlag.js'
import { shareActions, DEFAULT_SUBJECT } from '../lib/shareOptions'
import type { Recipient, SendRequest, SendResult, RecipientOutcome } from '../lib/shareSend'
import { actionsFromOptions, resolutionFromLink, resultFromSend, suggestionsFromResponse } from '../lib/contract'
import type { ShareGateway, ShareSuggestion, ShareTarget } from '../types'

const MOCK_SUGGESTIONS: ShareSuggestion[] = [
  { recipient: { type: 'USER', id: 'u-aryan' }, name: 'Aryan Hamad' },
  { recipient: { type: 'USER', id: 'u-dilan' }, name: 'Dilan Rahman' },
  { recipient: { type: 'GROUP', id: 'g-study' }, name: 'Study circle', isGroup: true },
  { recipient: { type: 'USER', id: 'u-hawre' }, name: 'Hawre Salih' },
  { recipient: { type: 'USER', id: 'u-sara' }, name: 'Sara Ali', asRequest: true },
  { recipient: { type: 'USER', id: 'u-kawa' }, name: 'Kawa Omar' },
  { recipient: { type: 'USER', id: 'u-lana' }, name: 'Lana Faris' },
  { recipient: { type: 'GROUP', id: 'g-family' }, name: 'Family', isGroup: true },
]

const delay = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

const mockGateway: ShareGateway = {
  async options(target) { await delay(60); return shareActions({ ...DEFAULT_SUBJECT, type: target.type }) },
  async suggestions(_t, _s, q) { await delay(80); const n = (q || '').trim().toLowerCase(); return n ? MOCK_SUGGESTIONS.filter(x => x.name.toLowerCase().includes(n)) : MOCK_SUGGESTIONS },
  async send(req) {
    await delay(150)
    // The mock behaves like the server: the 3rd recipient is "blocked" so the partial-result UI is reachable in mock mode.
    const results: RecipientOutcome[] = req.recipients.map((recipient, i) =>
      i === 2 ? { recipient, status: 'EXCLUDED', reason: 'BLOCKED' } : { recipient, status: 'SENT' })
    return { results }
  },
  async link(target) { await delay(40); return { url: `https://nibras.example/${target.type === 'REEL' ? 'r' : target.type === 'PROFILE' ? 'u' : 'p'}/${target.id.slice(0, 9)}` } },
  async resolve(token) { await delay(60); return token.startsWith('gone') ? { status: 'unavailable' } : { status: 'ok', type: 'POST', id: token } },
  event() { /* analytics: nothing to record in mock mode */ },
}

async function legacyLink(target: ShareTarget): Promise<{ url: string }> {
  const id = encodeURIComponent(target.id)
  if (target.type === 'QUESTION') {
    const info: any = await http.get(`/api/v1/questions/${id}/share-link`)    // the question's own short link (qna.shareLink)
    const url = info?.shortUrl || info?.canonicalUrl
    if (!url) throw new Error('NO_LINK')
    return { url: String(url) }
  }
  const res: any = target.type === 'REEL' || target.type === 'POST'
    ? await http.get(`/api/v1/posts/${id}/share/link`)
    : target.type === 'PROFILE' ? await http.get(`/api/v1/users/${id}/share/link`) : null
  const url = res?.shortUrl || res?.url
  if (!url) throw new Error('NO_LINK')
  return { url: String(url) }
}

const httpGateway: ShareGateway = {
  async options(target, signal) {
    try {
      const r: any = await http.get('/api/v1/share/options', { type: target.type, id: target.id }, { signal } as any)
      return actionsFromOptions(r)
    } catch (e) {
      if (!isNotFound(e)) throw e
      return shareActions({ ...DEFAULT_SUBJECT, type: target.type })      // older server: the local matrix
    }
  },
  async suggestions(target, signal, q) {
    try {
      const r: any = await http.get('/api/v1/share/suggestions', { type: target.type, id: target.id, q: q || undefined, limit: 24 }, { signal } as any)
      return suggestionsFromResponse(r)
    } catch (e) {
      if (!isNotFound(e)) throw e
      return []                                                            // the sheet falls back to the chat inbox list
    }
  },
  async send(req) {
    try {
      const r: any = await http.post('/api/v1/share/send', { ...req, contentType: req.contentType })
      return resultFromSend(r)
    } catch (e) {
      if (!isNotFound(e)) throw e
      return legacySend(req)
    }
  },
  async link(target) {
    try {
      const r: any = await http.post('/api/v1/share/link', { contentType: target.type, contentId: target.id })
      const url = r?.url || r?.shortUrl
      if (!url) throw new Error('NO_LINK')
      return { url: String(url) }
    } catch (e) {
      if (!isNotFound(e)) throw e
      return legacyLink(target)
    }
  },
  async resolve(token, opts) {
    try {
      /* GET /links/{token} is public: a guest asks it anonymously (never the authenticated path, never a token refresh). */
      const r: any = await http.get(`/api/v1/links/${encodeURIComponent(token)}`, undefined, opts?.guest ? { anon: true } : undefined)
      return resolutionFromLink(r)
    } catch (e) {
      const st = (e as any)?.status
      if (st === 404 || st === 410 || st === 403) return { status: 'unavailable' }
      throw e
    }
  },
  event(name, target, extra) {
    http.post('/api/v1/share/events', { event: name, contentType: target.type, contentId: target.id, source: 'app', ...extra }).catch(() => { /* analytics never blocks */ })
  },
}

/** Older servers: a share IS a TEXT message carrying the short link (ChatShareScreen grammar), one per chat, sequentially. */
async function legacySend(req: SendRequest): Promise<SendResult> {
  const { api } = await import('@/shared/api')
  const { shareMessageBody } = await import('@/shared/lib/shareLinks')
  const link = await legacyLink({ type: req.contentType as ShareTarget['type'], id: req.contentId })
  const results: RecipientOutcome[] = []
  for (const recipient of req.recipients as Recipient[]) {
    try {
      await (api as any).chat.messages.send(recipient.id, {
        clientNonce: `${req.idempotencyKey}:${recipient.id}`, type: 'TEXT', body: shareMessageBody(link.url, req.message ?? ''),
      })
      results.push({ recipient, status: 'SENT' })
    } catch { results.push({ recipient, status: 'FAILED' }) }
  }
  return { results }
}

/** Q&A questions are not part of the backend's share contract: local matrix, no suggestions (the sheet lists the chat inbox),
 *  the question's own short link, and one TEXT message per chat. */
const questionGateway: ShareGateway = {
  async options(target) { return shareActions({ ...DEFAULT_SUBJECT, type: target.type, allowAddToStory: false }) },
  async suggestions() { return [] },
  async send(req) {
    const res = await legacySend(req)
    /* The old flow counted a share only once a send actually landed — keep that (QnA `recordShare`). */
    if (res.results.some(r => r.status === 'SENT')) {
      try { await http.post(`/api/v1/questions/${encodeURIComponent(req.contentId)}/share`, {}) } catch { /* the counter is best effort */ }
    }
    return res
  },
  link: target => legacyLink(target),
  async resolve() { return { status: 'unavailable' } },
  event() { /* no analytics for questions */ },
}
const pick = (target: ShareTarget | null): ShareGateway => (target?.type === 'QUESTION' ? questionGateway : mockEnabled() ? mockGateway : httpGateway)

/** The gateway for the current mode (re-evaluated per call so the dev mock switch works without a reload). */
export const shareGateway: ShareGateway = {
  options: (t, s) => pick(t).options(t, s),
  suggestions: (t, s, q) => pick(t).suggestions(t, s, q),
  send: r => (r.contentType === 'QUESTION' ? questionGateway : mockEnabled() ? mockGateway : httpGateway).send(r),
  link: t => pick(t).link(t),
  resolve: (tk, opts) => (mockEnabled() ? mockGateway : httpGateway).resolve(tk, opts),
  event: (n, t, e) => pick(t).event(n, t, e),
}
