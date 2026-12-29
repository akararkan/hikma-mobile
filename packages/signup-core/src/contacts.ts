// contacts.ts — phone-contact discovery: what leaves the phone, how numbers are protected, who may be shown, and which permission screen to use.
// Pure functions (hmacNumber lives in hmac.ts: it needs node:crypto, which React Native does not have). The phone-number parser is passed in (src/phoneParser.ts or libphonenumber), so these rules stay testable.
// Contact NAMES never leave the device: DeviceContact has no name field on purpose.

// ───────────────────────── what is uploaded ─────────────────────────
export interface ParsedNumber { readonly e164: string; readonly mobile: boolean }
export type NumberParser = (raw: string, region: string) => ParsedNumber | null;
export interface DeviceContact { readonly numbers: readonly string[] }
export const UPLOAD = { maxContacts: 5000, maxNumbersPerContact: 3, batchSize: 500 } as const;

export interface PrepareOptions {
  readonly region: string; readonly parse: NumberParser; readonly ownE164?: string | null;
  readonly maxContacts?: number; readonly maxNumbersPerContact?: number; readonly batchSize?: number;
}
export interface UploadEntry { readonly e164: string; readonly contactIndexes: readonly number[] }
export interface PrepareStats {
  readonly contacts: number; readonly considered: number; readonly overCap: number; readonly numbersSeen: number; readonly numbersOverLimit: number;
  readonly invalid: number; readonly landline: number; readonly own: number; readonly duplicate: number; readonly unique: number;
}
export interface Prepared {
  readonly numbers: readonly string[];          // what is sent: unique E.164, sorted, nothing else
  readonly entries: readonly UploadEntry[];     // stays on the phone: entries[i] is numbers[i] and the contacts it came from
  readonly batches: readonly (readonly string[])[];
  readonly stats: PrepareStats;
}
export function chunk<T>(xs: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += Math.max(1, size)) out.push(xs.slice(i, i + Math.max(1, size)));
  return out;
}
/** Turns the address book into the smallest possible upload: unique mobile numbers in E.164, sorted. Own number, landlines, junk and duplicates are dropped. */
export function prepareUpload(contacts: readonly DeviceContact[], o: PrepareOptions): Prepared {
  const cap = o.maxContacts ?? UPLOAD.maxContacts;
  const per = o.maxNumbersPerContact ?? UPLOAD.maxNumbersPerContact;
  let considered = 0, seen = 0, overLimit = 0, invalid = 0, landline = 0, own = 0, duplicate = 0;
  const byNumber = new Map<string, number[]>();
  for (let ci = 0; ci < Math.min(contacts.length, cap); ci++) {
    considered++;
    const all = contacts[ci]!.numbers;
    overLimit += Math.max(0, all.length - per);
    for (const raw of all.slice(0, per)) {
      seen++;
      const p = o.parse(raw, o.region);
      if (!p) { invalid++; continue; }
      if (!p.mobile) { landline++; continue; }
      if (o.ownE164 && p.e164 === o.ownE164) { own++; continue; }
      const list = byNumber.get(p.e164);
      if (list) { duplicate++; if (!list.includes(ci)) list.push(ci); } else byNumber.set(p.e164, [ci]);
    }
  }
  const numbers = [...byNumber.keys()].sort();
  const entries = numbers.map(e164 => ({ e164, contactIndexes: byNumber.get(e164)! }));
  return {
    numbers, entries, batches: chunk(numbers, o.batchSize ?? UPLOAD.batchSize),
    stats: { contacts: contacts.length, considered, overCap: Math.max(0, contacts.length - cap), numbersSeen: seen, numbersOverLimit: overLimit, invalid, landline, own, duplicate, unique: numbers.length },
  };
}

// ───────────────────────── protecting numbers on the server ─────────────────────────
/** Show a number without exposing it: "+•••••••4567". */
export function maskPhone(e164: string): string {
  const d = e164.replace(/\D/gu, '');
  return d.length < 8 ? '••••' : `+${'•'.repeat(d.length - 4)}${d.slice(-4)}`;
}

// ───────────────────────── stopping number harvesting ─────────────────────────
/** True when a big upload is mostly counting up through numbers (…4001, 4002, 4003). A real address book is not like that. */
export function looksLikeEnumeration(e164s: readonly string[], minCount = 50): boolean {
  const nums = e164s.map(x => x.replace(/\D/gu, '')).filter(x => x.length >= 7).map(x => BigInt(x)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (nums.length < minCount) return false;
  let near = 0;
  for (let i = 1; i < nums.length; i++) if (nums[i]! - nums[i - 1]! <= 2n) near++;
  return near / (nums.length - 1) >= 0.5;
}
export const BUDGET = { newAccountHours: 24, newAccountPerDay: 1000, perDay: 5000, maxPerRequest: 500 } as const;
export interface BudgetInput { readonly accountAgeHours: number; readonly uploadedLast24h: number; readonly requested: number; readonly flaggedEnumeration: boolean }
/** How many numbers of this request may be looked up now. New accounts get less. A flagged account gets nothing. */
export function uploadBudget(c: BudgetInput): { readonly allowed: number; readonly why: 'ok' | 'flagged' | 'daily_cap' | 'request_cap' } {
  if (c.flaggedEnumeration) return { allowed: 0, why: 'flagged' };
  const cap = c.accountAgeHours < BUDGET.newAccountHours ? BUDGET.newAccountPerDay : BUDGET.perDay;
  const remaining = Math.max(0, cap - Math.max(0, c.uploadedLast24h));
  const requested = Math.max(0, c.requested);
  const allowed = Math.min(requested, remaining, BUDGET.maxPerRequest);
  if (allowed === requested) return { allowed, why: 'ok' };
  return { allowed, why: remaining <= BUDGET.maxPerRequest ? 'daily_cap' : 'request_cap' };
}

// ───────────────────────── who may be shown as a match ─────────────────────────
export type Discoverability = 'everyone' | 'mutual' | 'nobody';
export interface MatchCandidate {
  readonly isSelf: boolean; readonly suspended: boolean; readonly blockedEitherWay: boolean; readonly alreadyFollowing: boolean; readonly requestPending: boolean;
  readonly ageGroupMismatch: boolean; readonly discoverability: Discoverability; readonly candidateHasViewerNumber: boolean; readonly dismissed: boolean;
}
export type MatchRefusal = 'self' | 'suspended' | 'blocked' | 'already_following' | 'requested' | 'age_mismatch' | 'nobody' | 'not_mutual' | 'dismissed';
/** null = may be shown. Otherwise the first reason it may not. "mutual" means the other person also has the viewer's number saved. */
export function matchRefusal(c: MatchCandidate): MatchRefusal | null {
  if (c.isSelf) return 'self';
  if (c.suspended) return 'suspended';
  if (c.blockedEitherWay) return 'blocked';
  if (c.alreadyFollowing) return 'already_following';
  if (c.requestPending) return 'requested';
  if (c.ageGroupMismatch) return 'age_mismatch';
  if (c.discoverability === 'nobody') return 'nobody';
  if (c.discoverability === 'mutual' && !c.candidateHasViewerNumber) return 'not_mutual';
  if (c.dismissed) return 'dismissed';
  return null;
}
/** What new accounts get as "who can find me by my number". Minors are never found by number. */
export const defaultDiscoverability = (ageGroup: 'minor' | 'adult', adultDefault: Discoverability = 'everyone'): Discoverability => (ageGroup === 'minor' ? 'nobody' : adultDefault);

// ───────────────────────── the "who to follow" step ─────────────────────────
export interface StarterCandidate { readonly id: string }
export interface StarterItem { readonly id: string; readonly source: 'contact' | 'interest' | 'popular'; readonly topic?: string }
export interface StarterInput {
  readonly contacts: readonly StarterCandidate[]; readonly byTopic: Readonly<Record<string, readonly StarterCandidate[]>>; readonly topicOrder: readonly string[];
  readonly popular: readonly StarterCandidate[]; readonly excludeIds?: ReadonlySet<string>; readonly limit?: number; readonly maxContacts?: number; readonly minPopular?: number;
}
/** Contacts first (capped), then one account per chosen topic in turn, then popular accounts. No duplicates. The caller has already removed blocked, private, minor-mismatch and followed accounts. */
export function buildStarterFollowList(i: StarterInput): StarterItem[] {
  const limit = i.limit ?? 30, maxContacts = i.maxContacts ?? 12, minPopular = i.minPopular ?? 6;
  const seen = new Set(i.excludeIds ?? []);
  const out: StarterItem[] = [];
  const take = (id: string, item: StarterItem): boolean => {
    if (seen.has(id) || out.length >= limit) return false;
    seen.add(id); out.push(item); return true;
  };
  let nContacts = 0;
  for (const c of i.contacts) { if (nContacts >= maxContacts) break; if (take(c.id, { id: c.id, source: 'contact' })) nContacts++; }
  const popularFree = new Set(i.popular.map(c => c.id).filter(id => !seen.has(id))).size;           // keep room for popular accounts only if there are some
  const topicRoom = Math.max(0, limit - Math.min(minPopular, popularFree) - out.length);
  const cursor = new Map<string, number>();
  let added = 0, progressed = true;
  while (added < topicRoom && progressed) {
    progressed = false;
    for (const t of i.topicOrder) {
      if (added >= topicRoom) break;
      const list = i.byTopic[t] ?? [];
      let p = cursor.get(t) ?? 0;
      while (p < list.length && seen.has(list[p]!.id)) p++;
      if (p < list.length) { take(list[p]!.id, { id: list[p]!.id, source: 'interest', topic: t }); added++; progressed = true; p++; }
      cursor.set(t, p);
    }
  }
  for (const c of i.popular) take(c.id, { id: c.id, source: 'popular' });
  return out;
}

// ───────────────────────── which contacts screen to show ─────────────────────────
export type Platform = 'ios' | 'android' | 'web';
export type PermissionStatus = 'not_determined' | 'limited' | 'authorized' | 'denied' | 'restricted';
export type ContactsAction =
  | 'show_explainer' | 'request_permission' | 'sync' | 'sync_and_offer_more' | 'open_picker' | 'manual_only' | 'manual_with_settings_hint';
export interface ContactsPlanInput {
  readonly platform: Platform; readonly status: PermissionStatus; readonly explainerAccepted: boolean;
  /** Android only: "picker" = no permission needed (default). "read_contacts" = the app declared READ_CONTACTS to Google Play and was approved. */
  readonly androidMode?: 'picker' | 'read_contacts';
}
/** One decision for the whole contacts step. Never ask again after "denied": show a hint the person can tap. Always keep a way to continue without contacts. */
export function contactsAction(i: ContactsPlanInput): ContactsAction {
  if (i.platform === 'web') return 'manual_only';
  if (i.status === 'restricted') return 'manual_only';
  if (i.platform === 'ios') {
    if (i.status === 'authorized') return i.explainerAccepted ? 'sync' : 'show_explainer';
    if (i.status === 'limited') return i.explainerAccepted ? 'sync_and_offer_more' : 'show_explainer';
    if (i.status === 'denied') return 'manual_with_settings_hint';
    return i.explainerAccepted ? 'request_permission' : 'show_explainer';
  }
  if ((i.androidMode ?? 'picker') === 'picker') return i.explainerAccepted ? 'open_picker' : 'show_explainer';
  if (i.status === 'authorized') return i.explainerAccepted ? 'sync' : 'show_explainer';
  if (i.status === 'denied') return 'open_picker';
  return i.explainerAccepted ? 'request_permission' : 'show_explainer';
}
