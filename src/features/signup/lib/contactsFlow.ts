/* =========================================================
   Step 9 and Settings "Contacts": the rules, with no screen and
   no phone in them.

     - which screen to show (signup-core's contactsAction, fed with
       what the OS said);
     - what leaves the phone: numbers ONLY. `numbersOf` keeps the
       phone-number strings of whatever the address book gave and
       drops everything else on the spot (no name, email, photo or
       note is ever copied out of it);
     - the upload: unique E.164 mobile numbers, batches of at most
       500, each batch one POST with { numbers, offset, storeEdges };
     - what to do when the server says "enough for today".

   Pure and injectable (the network call is a function argument), so
   lib/__tests__/contacts.test.mjs runs it all with a fake. Nothing
   here logs, stores or returns a phone number to a screen: the
   screens receive the server's cards, never a number.
   ========================================================= */
import {
  UPLOAD, contactsAction, prepareUpload,
  type ContactsAction, type DeviceContact, type PermissionStatus, type Platform, type Prepared,
} from '@nibras/signup-core'
import { appNumberParser } from './numberParser.ts'
import type { Consent, MatchAnswer, MatchEntry, MatchRequest } from '../api/meApi.ts'
import type { Res } from '../api/signupApi.ts'
import type { SignupFailure } from './errors.ts'

/** What expo-contacts answers for permission (the parts we use). */
export interface PermissionAnswer {
  readonly status: 'granted' | 'denied' | 'undetermined'
  /** iOS 18: 'limited' = the person shared only some contacts. */
  readonly accessPrivileges?: 'all' | 'limited' | 'none'
}

export function permissionStatusOf(a: PermissionAnswer | null): PermissionStatus {
  if (!a) return 'not_determined'
  if (a.status === 'granted') return a.accessPrivileges === 'limited' ? 'limited' : 'authorized'
  return a.status === 'denied' ? 'denied' : 'not_determined'
}

export type AndroidMode = 'picker' | 'read_contacts'

/** One decision for the whole step. Always `show_explainer` until the person agreed; never asks again after a denial. */
export function planContacts(i: { platform: Platform; permission: PermissionAnswer | null; explainerAccepted: boolean; androidMode?: AndroidMode }): ContactsAction {
  return contactsAction({ platform: i.platform, status: permissionStatusOf(i.permission), explainerAccepted: i.explainerAccepted, androidMode: i.androidMode ?? 'picker' })
}

/** The shape we read from an address book entry. We look at `phoneNumbers[].number` and nothing else. */
export interface RawContact { readonly phoneNumbers?: readonly { readonly number?: string | null }[] | null }

/** Phone numbers only. The result type has no field for anything else, so nothing else can leave. */
export function numbersOf(contacts: readonly RawContact[]): DeviceContact[] {
  const out: DeviceContact[] = []
  for (const c of contacts) {
    const numbers = (c.phoneNumbers ?? []).map(p => p.number).filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    if (numbers.length) out.push({ numbers })
  }
  return out
}

/** The smallest upload for these contacts: unique mobile numbers in E.164, sorted, in batches of 500. The device region fills a missing country code. */
export function buildUpload(contacts: readonly DeviceContact[], region: string): Prepared {
  return prepareUpload(contacts, { region, parse: appNumberParser })
}

/** Whether the server should also keep the one-way codes: only when sync is on AND the person asked to be told, or chose "mutual". */
export const wantsEdges = (c: Consent): boolean => c.syncEnabled && (c.notifyJoined || c.discoverableBy === 'mutual')

/** Why an upload stopped before the end. null = it ran to the end. */
export type StopReason = 'cancelled' | 'budget' | 'flagged' | 'daily_cap' | 'request_cap' | 'minor' | 'offline' | 'error'

export interface UploadResult {
  /** One entry per person, the first card the server gave. Cards only: never a number. */
  readonly matches: readonly MatchEntry[]
  /** How many numbers the server actually looked up. */
  readonly checked: number
  readonly stopped: StopReason | null
}

export interface UploadOptions {
  readonly storeEdges: boolean
  /** Where this upload starts in the whole upload (the picker adds contacts one at a time). */
  readonly startOffset?: number
  readonly isCancelled?: () => boolean
  readonly onProgress?: (done: number, total: number) => void
}

export type MatchPost = (r: MatchRequest) => Promise<Res<MatchAnswer>>

function stopOfFailure(f: SignupFailure): StopReason {
  if (f.kind === 'offline') return 'offline'
  if (f.code === 'CONTACTS_BUDGET') return 'budget'
  if (f.code === 'CONTACTS_FLAGGED') return 'flagged'
  if (f.code === 'CONTACTS_MINOR') return 'minor'
  return f.status === 429 ? 'budget' : 'error'
}

/** Sends the batches one after another and gathers the matches. Stops at the first refusal, or when the person cancels, and keeps what it has. */
export async function uploadBatches(batches: readonly (readonly string[])[], post: MatchPost, o: UploadOptions): Promise<UploadResult> {
  const total = batches.reduce((n, b) => n + b.length, 0)
  const seen = new Map<string, MatchEntry>()
  let offset = o.startOffset ?? 0
  let checked = 0
  let stopped: StopReason | null = null
  for (const batch of batches) {
    if (o.isCancelled?.()) { stopped = 'cancelled'; break }
    const r = await post({ numbers: batch.slice(0, UPLOAD.batchSize), offset, storeEdges: o.storeEdges })
    if (!r.ok) { stopped = stopOfFailure(r.failure); break }
    for (const m of r.value.matches) if (!seen.has(m.userId)) seen.set(m.userId, m)
    checked += r.value.allowed
    offset += batch.length
    o.onProgress?.(Math.min(total, offset - (o.startOffset ?? 0)), total)
    if (r.value.allowed < batch.length) {
      /* The server looked up fewer numbers than were sent: it is out of budget (or the account is flagged or a minor). Say why, once. */
      const why = r.value.why
      stopped = why === 'daily_cap' || why === 'request_cap' || why === 'flagged' || why === 'minor' ? why : 'budget'
      break
    }
  }
  return { matches: [...seen.values()], checked, stopped }
}

/** The sentence key for a stop reason (null = nothing to say). */
export function stopKey(reason: StopReason | null):
  | 'onb.contacts.cancelled' | 'onb.contacts.stop.daily_cap' | 'onb.contacts.stop.request_cap' | 'onb.contacts.stop.flagged'
  | 'onb.contacts.stop.minor' | 'onb.contacts.stop.budget' | 'onb.contacts.stop.offline' | 'onb.contacts.stop.error' | null {
  switch (reason) {
    case null: return null
    case 'cancelled': return 'onb.contacts.cancelled'
    default: return `onb.contacts.stop.${reason}` as const
  }
}

/** The full set of reasons that have a sentence (the test checks each one has a string). */
export const STOP_REASONS: readonly StopReason[] = ['cancelled', 'budget', 'flagged', 'daily_cap', 'request_cap', 'minor', 'offline', 'error']
