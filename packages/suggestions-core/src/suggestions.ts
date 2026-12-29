// suggestions.ts — who to suggest ("People you may know", "Popular accounts"), in what order, and when to notify.
// Pure logic. No database, no framework. The server fills `Candidate` from SQL; the app only shows the result.

export interface Candidate {
  readonly id: string;
  // relationship to the viewer (all computed by the server for THIS viewer)
  readonly mutualCount: number;        // people the viewer follows who follow this account
  readonly inViewerContacts: boolean;  // matched from the viewer's OWN synced contacts (consent required)
  readonly interactions28d: number;    // viewer's own views / likes / story replies of this account in 28 days
  readonly followsViewer: boolean;
  readonly sameRegion: boolean;
  readonly sharedInterests: number;
  // account quality
  readonly followerCount: number;
  readonly accountAgeDays: number;
  readonly postsLast30d: number;
  readonly engagementRate: number;     // (likes + comments) per post / followers, 0..1
  readonly verified: boolean;
  readonly hasActiveStory: boolean;
  readonly reportCount30d: number;
  readonly hasAvatar: boolean;
  // exclusions (any true = never suggest)
  readonly isSelf: boolean;
  readonly blockedEitherWay: boolean;
  readonly alreadyFollowing: boolean;
  readonly requestPending: boolean;
  readonly suspended: boolean;
  readonly optedOut: boolean;          // this account switched off "suggest my account to others"
  readonly ageGroupMismatch: boolean;  // protection rule between adults and minors (decision 8)
  readonly dismissedAtMs: number | null;
  readonly hiddenForever: boolean;
}

export interface Policy {
  readonly dismissCooldownDays: number;
  readonly maxReports30d: number;
  readonly minAccountAgeDays: number;
  readonly famous: {
    readonly minFollowers: number; readonly minAccountAgeDays: number; readonly minPosts30d: number;
    /** (likes + comments) per post / followers. Accounts with many followers and almost no reactions look bought. */
    readonly minEngagement: number;
  };
}
export const DEFAULT_POLICY: Policy = {
  dismissCooldownDays: 60, maxReports30d: 3, minAccountAgeDays: 1,
  famous: { minFollowers: 1000, minAccountAgeDays: 30, minPosts30d: 4, minEngagement: 0.01 },
};

export type Ineligible =
  | 'self' | 'blocked' | 'already_following' | 'request_pending' | 'suspended' | 'opted_out' | 'age_group'
  | 'hidden_forever' | 'dismissed' | 'reported' | 'too_new' | 'empty_profile';

/** null = may be suggested. The first matching reason wins; the order is the order of the checks below. */
export function ineligibleReason(c: Candidate, nowMs: number, p: Policy = DEFAULT_POLICY): Ineligible | null {
  if (c.isSelf) return 'self';
  if (c.blockedEitherWay) return 'blocked';
  if (c.alreadyFollowing) return 'already_following';
  if (c.requestPending) return 'request_pending';
  if (c.suspended) return 'suspended';
  if (c.optedOut) return 'opted_out';
  if (c.ageGroupMismatch) return 'age_group';
  if (c.hiddenForever) return 'hidden_forever';
  if (c.dismissedAtMs !== null && nowMs - c.dismissedAtMs < p.dismissCooldownDays * 86_400_000) return 'dismissed';
  if (c.reportCount30d >= p.maxReports30d) return 'reported';
  if (c.accountAgeDays < p.minAccountAgeDays) return 'too_new';
  if (!c.hasAvatar && c.postsLast30d === 0 && c.followerCount === 0) return 'empty_profile';
  return null;
}

export interface Weights {
  readonly mutual: number; readonly contact: number; readonly interaction: number; readonly followsYou: number;
  readonly region: number; readonly interest: number; readonly interestCap: number; readonly popularity: number; readonly story: number;
}
export const DEFAULT_WEIGHTS: Weights = {
  mutual: 3, contact: 4, interaction: 2, followsYou: 2, region: 0.5, interest: 0.7, interestCap: 5, popularity: 0.3, story: 0.5,
};

const ln1p = (x: number): number => Math.log(1 + Math.max(0, Number.isFinite(x) ? x : 0));

/** "People you may know": closeness first, popularity only as a small push. Same inputs always give the same score. */
export function relationScore(c: Candidate, w: Weights = DEFAULT_WEIGHTS): number {
  return w.mutual * ln1p(c.mutualCount)
    + (c.inViewerContacts ? w.contact : 0)
    + w.interaction * ln1p(c.interactions28d)
    + (c.followsViewer ? w.followsYou : 0)
    + (c.sameRegion ? w.region : 0)
    + w.interest * Math.min(Math.max(0, c.sharedInterests), w.interestCap)
    + w.popularity * ln1p(c.followerCount)
    + (c.hasActiveStory ? w.story : 0);
}

/** Is this account "famous" enough to be shown in Popular accounts? */
export function isFamous(c: Candidate, p: Policy = DEFAULT_POLICY): boolean {
  const f = p.famous;
  if (c.followerCount < f.minFollowers || c.accountAgeDays < f.minAccountAgeDays || c.postsLast30d < f.minPosts30d) return false;
  if (c.engagementRate < f.minEngagement) return false;
  return true;
}

/** Popular accounts ranking: reach (log), real engagement, activity, verification. */
export function famousScore(c: Candidate): number {
  const engagement = Math.min(Math.max(0, c.engagementRate), 0.2) / 0.2;     // 0..1, capped so tiny accounts with 1 fan do not win
  const activity = Math.min(Math.max(0, c.postsLast30d), 30) / 30;
  return 2 * ln1p(c.followerCount) + 8 * engagement + 2 * activity + (c.verified ? 2 : 0) + (c.hasActiveStory ? 0.5 : 0);
}

export type ReasonKey = 'in_contacts' | 'mutual' | 'follows_you' | 'engaged' | 'interest' | 'popular' | 'near_you';
export interface Reason { readonly key: ReasonKey; readonly count?: number }
/** One label per card. It never says who looked at whom; "engaged" is only the viewer's own activity. */
export function reasonOf(c: Candidate, famous: boolean): Reason {
  if (c.inViewerContacts) return { key: 'in_contacts' };
  if (c.mutualCount >= 1) return { key: 'mutual', count: c.mutualCount };
  if (c.followsViewer) return { key: 'follows_you' };
  if (c.interactions28d >= 1) return { key: 'engaged' };
  if (c.sharedInterests >= 1) return { key: 'interest' };
  if (famous) return { key: 'popular' };
  return { key: 'near_you' };
}

export interface Suggestion { readonly id: string; readonly score: number; readonly reason: Reason; readonly famous: boolean; readonly hasActiveStory: boolean }
export interface BuildOptions { readonly limit: number; readonly famousEvery: number; readonly maxPerReason: number; readonly nowMs: number; readonly policy?: Policy; readonly weights?: Weights }

/**
 * Builds the list shown to one viewer.
 *  1. drop everyone who is not eligible
 *  2. rank people by relationScore, famous accounts by famousScore
 *  3. mix: every `famousEvery`-th slot is a famous account when one is left (0 = no famous slots)
 *  4. an account appears once; no more than `maxPerReason` cards share the same reason
 * Ties are broken by id so the list is stable between refreshes.
 */
export function buildSuggestions(cands: readonly Candidate[], o: BuildOptions): Suggestion[] {
  const p = o.policy ?? DEFAULT_POLICY;
  const ok = cands.filter(c => ineligibleReason(c, o.nowMs, p) === null);
  const cmp = (a: { score: number; id: string }, b: { score: number; id: string }): number => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const mk = (c: Candidate, score: number, famous: boolean): Suggestion => ({ id: c.id, score, reason: reasonOf(c, famous), famous, hasActiveStory: c.hasActiveStory });
  const people = ok.filter(c => c.mutualCount > 0 || c.inViewerContacts || c.interactions28d > 0 || c.followsViewer || c.sharedInterests > 0 || c.sameRegion)
    .map(c => mk(c, relationScore(c, o.weights), isFamous(c, p))).sort(cmp);
  const famous = ok.filter(c => isFamous(c, p)).map(c => mk(c, famousScore(c), true)).sort(cmp);

  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const perReason = new Map<ReasonKey, number>();
  // `nextFrom` already skips accounts that are used or whose reason is full, so `take` only records.
  const take = (s: Suggestion): void => {
    seen.add(s.id); perReason.set(s.reason.key, (perReason.get(s.reason.key) ?? 0) + 1); out.push(s);
  };
  let pi = 0, fi = 0;
  const nextFrom = (list: Suggestion[], i: number): [Suggestion | undefined, number] => {
    while (i < list.length) {
      const s = list[i]!;
      i++;
      if (!seen.has(s.id) && (perReason.get(s.reason.key) ?? 0) < o.maxPerReason) return [s, i];
    }
    return [undefined, i];
  };
  while (out.length < o.limit) {
    const slot = out.length + 1;
    const wantFamous = o.famousEvery > 0 && slot % o.famousEvery === 0;
    const order: Array<'f' | 'p'> = wantFamous ? ['f', 'p'] : ['p', 'f'];
    let placed = false;
    for (const k of order) {
      const [s, ni] = k === 'f' ? nextFrom(famous, fi) : nextFrom(people, pi);
      if (k === 'f') fi = ni; else pi = ni;
      if (s) { take(s); placed = true; break; }
    }
    if (!placed) break;
  }
  return out;
}

// ───────────────────────── notifications ─────────────────────────
export type NotifKind = 'follow_back' | 'friend_joined' | 'weekly_suggestions' | 'popular_pick';

export interface NotifContext {
  readonly nowMs: number;
  readonly tzOffsetMinutes: number;                 // user's offset from UTC, e.g. 180 for Baghdad
  readonly quietStartHour: number;                  // 22
  readonly quietEndHour: number;                    // 8
  readonly enabled: Readonly<Record<NotifKind, boolean>>;
  readonly appOpenNow: boolean;                     // foreground: show in the app, not as a push
  readonly sentLast24h: number;                     // all suggestion-type pushes (everything except follow_back)
  readonly lastSentMs: Readonly<Partial<Record<NotifKind, number>>>;
  readonly sentThisMonth: Readonly<Partial<Record<NotifKind, number>>>;
  readonly eventAgeMs: number;                      // how long ago the thing happened
}
export type NotifDecision =
  | { readonly action: 'send' }
  | { readonly action: 'defer'; readonly untilMs: number }
  | { readonly action: 'in_app' }
  | { readonly action: 'skip'; readonly why: 'disabled' | 'cap' | 'cooldown' | 'expired' };

export const NOTIF_RULES = {
  maxSuggestionPushesPerDay: 1,
  cooldownMs: { follow_back: 0, friend_joined: 6 * 3_600_000, weekly_suggestions: 6.5 * 86_400_000, popular_pick: 14 * 86_400_000 } as Record<NotifKind, number>,
  maxPerMonth: { follow_back: Infinity, friend_joined: 8, weekly_suggestions: 5, popular_pick: 2 } as Record<NotifKind, number>,
  expireAfterMs: { follow_back: 24 * 3_600_000, friend_joined: 48 * 3_600_000, weekly_suggestions: 24 * 3_600_000, popular_pick: 24 * 3_600_000 } as Record<NotifKind, number>,
};

/** Is `nowMs` inside quiet hours for this user? Handles windows that cross midnight (22 to 8). */
export function inQuietHours(nowMs: number, tzOffsetMinutes: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  const local = (((Math.floor(nowMs / 60_000) + tzOffsetMinutes) % 1440) + 1440) % 1440 / 60;
  return startHour < endHour ? local >= startHour && local < endHour : local >= startHour || local < endHour;
}
/** The next moment when quiet hours end (strictly after nowMs), as UTC milliseconds. */
export function quietEndsAt(nowMs: number, tzOffsetMinutes: number, endHour: number): number {
  const localMin = ((Math.floor(nowMs / 60_000) + tzOffsetMinutes) % 1440 + 1440) % 1440;
  const target = endHour * 60;
  const delta = (target - localMin + 1440) % 1440 || 1440;
  return (Math.floor(nowMs / 60_000) + delta) * 60_000;
}

export function decideNotification(kind: NotifKind, c: NotifContext): NotifDecision {
  if (!c.enabled[kind]) return { action: 'skip', why: 'disabled' };
  if (c.eventAgeMs > NOTIF_RULES.expireAfterMs[kind]) return { action: 'skip', why: 'expired' };
  if (kind !== 'follow_back' && c.sentLast24h >= NOTIF_RULES.maxSuggestionPushesPerDay) return { action: 'skip', why: 'cap' };
  if ((c.sentThisMonth[kind] ?? 0) >= NOTIF_RULES.maxPerMonth[kind]) return { action: 'skip', why: 'cap' };
  const last = c.lastSentMs[kind];
  if (last !== undefined && c.nowMs - last < NOTIF_RULES.cooldownMs[kind]) return { action: 'skip', why: 'cooldown' };
  if (c.appOpenNow) return { action: 'in_app' };
  if (inQuietHours(c.nowMs, c.tzOffsetMinutes, c.quietStartHour, c.quietEndHour)) {
    const until = quietEndsAt(c.nowMs, c.tzOffsetMinutes, c.quietEndHour);
    // do not defer past the point where the event is too old to matter
    return until - c.nowMs + c.eventAgeMs > NOTIF_RULES.expireAfterMs[kind] ? { action: 'skip', why: 'expired' } : { action: 'defer', untilMs: until };
  }
  return { action: 'send' };
}

export interface FollowEvent { readonly actorId: string; readonly atMs: number }
export interface FollowGroup { readonly actors: readonly string[]; readonly others: number }
/** "Aso, Hana and 3 others followed you": events inside `windowMs` of the newest one are bundled; each actor counts once. */
export function groupFollowEvents(events: readonly FollowEvent[], windowMs: number, nameLimit = 2): FollowGroup | null {
  if (events.length === 0) return null;
  const newest = Math.max(...events.map(e => e.atMs));
  const inWin = events.filter(e => newest - e.atMs <= windowMs).sort((a, b) => b.atMs - a.atMs || (a.actorId < b.actorId ? -1 : 1));
  const uniq: string[] = [];
  for (const e of inWin) if (!uniq.includes(e.actorId)) uniq.push(e.actorId);
  const n = Math.max(1, Math.floor(nameLimit));
  return { actors: uniq.slice(0, n), others: Math.max(0, uniq.length - n) };
}
