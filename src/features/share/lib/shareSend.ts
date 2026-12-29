/* =========================================================
   Sending a share (brief §11.2, §13.2) — pure rules.

   · at most `MAX_RECIPIENTS` (10) per share, with a clear message and the sheet stays open;
   · ONE idempotency key per user ACTION: a double tap or a retry reuses it, so the server
     delivers once (a failed-only retry keeps the key too, only the failed recipients are re-sent);
   · the server returns a per-recipient result; the client turns it into: all sent / partial /
     none — and lists which recipients may be retried (failed ones, never excluded ones).
   ========================================================= */

export const MAX_RECIPIENTS = 10

export interface Recipient { type: 'USER' | 'GROUP'; id: string }

export interface SendRequest {
  contentType: 'POST' | 'REEL' | 'PROFILE' | 'STORY' | 'TAG' | 'QUESTION'
  contentId: string
  recipients: Recipient[]
  message?: string
  idempotencyKey: string
}

export type RecipientOutcome =
  | { recipient: Recipient; status: 'SENT' }
  | { recipient: Recipient; status: 'EXCLUDED'; reason?: string }   // blocked / cannot see it / privacy — silently excluded (§26 #16)
  | { recipient: Recipient; status: 'FAILED'; code?: string }

export interface SendResult { results: RecipientOutcome[] }

export type Selection = { ok: true } | { ok: false; reason: 'EMPTY' | 'TOO_MANY' }

export function validateSelection(count: number, max = MAX_RECIPIENTS): Selection {
  if (count <= 0) return { ok: false, reason: 'EMPTY' }
  if (count > max) return { ok: false, reason: 'TOO_MANY' }
  return { ok: true }
}

/** RFC-4122 v4 from an injectable random source (tests pass a counter; the app passes Math.random). */
export function newIdempotencyKey(rand: () => number = Math.random): string {
  const h = (n: number) => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('')
  return `${h(8)}-${h(4)}-4${h(3)}-${'89ab'[Math.floor(rand() * 4)]}${h(3)}-${h(12)}`
}

export function buildRequest(
  subject: { type: SendRequest['contentType']; id: string },
  recipients: Recipient[], message: string | undefined, idempotencyKey: string,
): SendRequest {
  const text = (message ?? '').trim()
  const seen = new Set<string>()
  const unique = recipients.filter(r => { const k = `${r.type}:${r.id}`; if (seen.has(k)) return false; seen.add(k); return true })
  return { contentType: subject.type, contentId: subject.id, recipients: unique, ...(text ? { message: text.slice(0, 500) } : {}), idempotencyKey }
}

export type SendSummary =
  | { kind: 'all'; sent: number }
  | { kind: 'partial'; sent: number; total: number; failed: Recipient[]; excluded: Recipient[] }
  | { kind: 'none'; failed: Recipient[]; excluded: Recipient[] }

export function summarize(res: SendResult): SendSummary {
  const sent = res.results.filter(r => r.status === 'SENT').length
  const failed = res.results.filter(r => r.status === 'FAILED').map(r => r.recipient)
  const excluded = res.results.filter(r => r.status === 'EXCLUDED').map(r => r.recipient)
  const total = res.results.length
  if (sent === total && total > 0) return { kind: 'all', sent }
  if (sent === 0) return { kind: 'none', failed, excluded }
  return { kind: 'partial', sent, total, failed, excluded }
}

/** Retry sends only the FAILED recipients, under the SAME key (the server dedupes the ones that already landed). */
export function retryRequest(prev: SendRequest, summary: SendSummary): SendRequest | null {
  if (summary.kind === 'all' || summary.failed.length === 0) return null
  return { ...prev, recipients: summary.failed }
}

/** Collapses concurrent sends with one key into one in-flight promise (double tap on Send). */
export class SendGuard<T> {
  private inflight = new Map<string, Promise<T>>()
  run(key: string, start: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key)
    if (existing) return existing
    const p = start().finally(() => { this.inflight.delete(key) })
    this.inflight.set(key, p)
    return p
  }
}
