/* =========================================================
   The signed-in client for steps 7 to 11 (docs/signup/API.md,
   "Signed in" table; base /api/v1).

   Same contract as api/signupApi.ts: typed, PURE, takes a
   `Transport` (the app's http layer in api/httpTransport.ts, a
   fake in the tests), never throws, answers `{ ok, value }` or
   `{ ok: false, failure }`.

   Privacy: the only phone numbers that ever pass through here are
   the E.164 strings in `match` and `edges` bodies, and they exist
   only in the arguments of that one call. Names are not a field of
   any request. Nothing here logs and nothing is kept.
   ========================================================= */
import type { SignupFailure } from '../lib/errors.ts'
import { failureOf, type Res, type Transport } from './signupApi.ts'

export type Discoverable = 'everyone' | 'mutual' | 'nobody'
export const DISCOVERABLE: readonly Discoverable[] = ['everyone', 'mutual', 'nobody']

export interface Topic { readonly id: string; readonly sortOrder: number }
export interface Interests { readonly more: readonly string[]; readonly less: readonly string[] }
export interface ContactsStatus {
  readonly syncEnabled: boolean
  readonly notifyJoined: boolean
  readonly discoverableBy: Discoverable
  readonly syncedAt: string | null
  readonly ageGroup: 'minor' | 'adult' | null
  /** false for minors: the contacts step is skipped without a word. */
  readonly canSync: boolean
}
export interface Consent { readonly syncEnabled: boolean; readonly notifyJoined: boolean; readonly discoverableBy: Discoverable }
export interface MatchRequest { readonly numbers: readonly string[]; readonly offset: number; readonly storeEdges: boolean }
export interface MatchEntry { readonly uploadIndex: number; readonly userId: string; readonly card: unknown }
export interface MatchAnswer { readonly matches: readonly MatchEntry[]; readonly allowed: number; readonly why: string }
export interface StarterEntry { readonly userId: string; readonly source: 'contact' | 'interest' | 'popular'; readonly topic: string | null; readonly card: unknown }

const MALFORMED: SignupFailure = { kind: 'api', status: 502, code: 'MALFORMED_RESPONSE', details: null }
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const strings = (v: unknown): string[] | null => (Array.isArray(v) && v.every(x => typeof x === 'string') ? (v as string[]) : null)
const isDiscoverable = (v: unknown): v is Discoverable => typeof v === 'string' && (DISCOVERABLE as readonly string[]).includes(v)

const BASE = '/api/v1'

export function createMeApi(transport: Transport) {
  async function run<T>(method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body: unknown, read: (json: unknown) => T | null): Promise<Res<T>> {
    let json: unknown
    try { json = await transport.call(method, `${BASE}${path}`, body) } catch (e) { return { ok: false, failure: failureOf(e) } }
    const value = read(json)
    return value === null ? { ok: false, failure: MALFORMED } : { ok: true, value }
  }

  return {
    /** The active topics, in the server's order. Labels live in the app (lib/onboardingStrings.ts). */
    topics: () => run<Topic[]>('GET', '/interests/topics', undefined, j => {
      if (!Array.isArray(j)) return null
      return j.flatMap(t => { const o = obj(t); return o && typeof o.id === 'string' ? [{ id: o.id, sortOrder: typeof o.sortOrder === 'number' ? o.sortOrder : 0 }] : [] })
    }),

    getInterests: () => run<Interests>('GET', '/me/interests', undefined, j => {
      const o = obj(j), more = strings(o?.more), less = strings(o?.less)
      return more && less ? { more, less } : null
    }),

    /** 3 to 10 `more`, up to 10 `less`, no overlap. Empty `more` AND `less` clears the choice (Settings). */
    saveInterests: (a: { more: readonly string[]; less: readonly string[] }) =>
      run<true>('PUT', '/me/interests', { more: a.more, less: a.less }, j => (obj(j) ? true : null)),

    /** The next step to show (`interests|avatar|contacts|follow|notifications`), or null when done / an older account.
     *  `guestNeeded` is `guestNotice.needed` (the one-time guest-mode card, BRIEF 5.2); it is absent when the server did not send it. */
    getOnboarding: () => run<{ step: string | null; guestNeeded?: boolean }>('GET', '/me/onboarding', undefined, j => {
      const o = obj(j)
      if (!o) return null
      const g = obj(o.guestNotice)
      const step = typeof o.step === 'string' ? o.step : null
      return g && typeof g.needed === 'boolean' ? { step, guestNeeded: g.needed } : { step }
    }),

    /** The one-time guest-mode card was seen (answers `{ needed: false }`). Idempotent. */
    ackGuestNotice: () => run<true>('POST', '/me/guest-notice/ack', {}, j => (obj(j) ? true : null)),

    /** A step id, or 'done'. */
    setOnboarding: (step: string) => run<true>('PUT', '/me/onboarding', { step }, j => (obj(j)?.ok === true ? true : null)),

    contactsStatus: () => run<ContactsStatus>('GET', '/me/contacts/status', undefined, j => {
      const o = obj(j)
      if (!o || typeof o.syncEnabled !== 'boolean' || typeof o.notifyJoined !== 'boolean') return null
      const age = o.ageGroup === 'minor' || o.ageGroup === 'adult' ? o.ageGroup : null
      return {
        syncEnabled: o.syncEnabled,
        notifyJoined: o.notifyJoined,
        discoverableBy: isDiscoverable(o.discoverableBy) ? o.discoverableBy : 'nobody',
        syncedAt: typeof o.syncedAt === 'string' ? o.syncedAt : null,
        ageGroup: age,
        canSync: o.canSync === true,
      }
    }),

    saveConsent: (c: Consent) =>
      run<true>('PUT', '/me/contacts/consent', { syncEnabled: c.syncEnabled, notifyJoined: c.notifyJoined, discoverableBy: c.discoverableBy }, j => (obj(j)?.ok === true ? true : null)),

    /** One batch of at most 500 E.164 numbers. The body holds numbers, an offset and a flag: nothing else, ever. */
    match: (r: MatchRequest) =>
      run<MatchAnswer>('POST', '/me/contacts/match', { numbers: r.numbers, offset: r.offset, storeEdges: r.storeEdges }, j => {
        const o = obj(j)
        if (!o || !Array.isArray(o.matches)) return null
        const matches = o.matches.flatMap(m => {
          const e = obj(m)
          return e && typeof e.userId === 'string' && typeof e.uploadIndex === 'number' ? [{ uploadIndex: e.uploadIndex, userId: e.userId, card: e.card }] : []
        })
        return { matches, allowed: typeof o.allowed === 'number' ? o.allowed : 0, why: typeof o.why === 'string' ? o.why : 'ok' }
      }),

    /** "Disconnect and delete": every stored number, features off. Answers how many were removed. */
    disconnect: () => run<{ removed: number }>('DELETE', '/me/contacts', undefined, j => {
      const o = obj(j)
      return o ? { removed: typeof o.edgesDeleted === 'number' ? o.edgesDeleted : 0 } : null
    }),

    /** Up to 30 people: contacts first, then the chosen topics, then popular. Follow with the existing follow call. */
    starterFollows: () => run<StarterEntry[]>('GET', '/me/starter-follows', undefined, j => {
      if (!Array.isArray(j)) return null
      return j.flatMap(x => {
        const o = obj(x)
        if (!o || typeof o.userId !== 'string') return []
        const source = o.source === 'contact' || o.source === 'interest' || o.source === 'popular' ? o.source : 'popular'
        return [{ userId: o.userId, source, topic: typeof o.topic === 'string' ? o.topic : null, card: o.card }]
      })
    }),
  }
}

export type MeApi = ReturnType<typeof createMeApi>
