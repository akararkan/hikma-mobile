// update.ts — when and how to ask a person to update the Nibras app (iOS, Android, web). Pure functions.
// No network, no storage, no clock (the caller passes "now"). The Spring Boot port must match golden.json.
// Words: "force" = the person cannot continue without updating. "soft" = a sheet they may close. "nudge" = a quiet line in Settings, no sheet.

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (code: string): Result<never> => ({ ok: false, code });

export type Platform = 'ios' | 'android' | 'web';
export const PLATFORMS: readonly Platform[] = ['ios', 'android', 'web'];
export const LANGS = ['ckb', 'ar', 'kmr', 'en'] as const;
export type Lang = (typeof LANGS)[number];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ───────────────────────── versions ─────────────────────────
export type Version = readonly number[];
const VERSION_RE = /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/;
/** 1 to 4 numbers separated by dots: "14", "1.4", "1.4.2", "1.4.2.7". No letters, no prerelease, no leading zeros. Anything else is null. */
export function parseVersion(raw: unknown): Version | null {
  if (typeof raw !== 'string' || !VERSION_RE.test(raw)) return null;
  return raw.split('.').map(Number);
}
/** Number by number, missing parts count as 0: 1.2 equals 1.2.0, and 1.10 is newer than 1.9. Returns -1, 0 or 1. */
export function compareVersions(a: Version, b: Version): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

// ───────────────────────── the policy the server publishes ─────────────────────────
export type Notes = { readonly [L in Lang]?: readonly string[] };
export interface NextMin { readonly version: string; readonly after: number }
export interface VersionPolicy {
  readonly platform: Platform;
  readonly latest: string;                 // newest build that is live in the store (or deployed, for web)
  readonly recommended: string | null;     // below this, the sheet is "soft" instead of a quiet nudge
  readonly minSupported: string;           // below this, the person must update
  readonly blocked: readonly string[];     // exact versions that must update even if above minSupported (a bad release)
  readonly nextMin: NextMin | null;        // a minimum that starts at a future time: the pre-announced deadline
  readonly minOs: string | null;           // the oldest OS the latest build runs on
  readonly rolloutPercent: number;         // 0 to 100: how many installs hear about the update (never applies to force)
  readonly requireVersionHeader: boolean;  // the server refuses requests that do not say their version
  readonly notes: Notes;                   // "what's new", at most 5 short lines per language
}

const NOTE_MAX = 140, NOTES_PER_LANG = 5, BLOCKED_MAX = 50;
// NIBRAS: \p{Cc}\p{Zl}\p{Zp} written as explicit ranges (Cc = U+0000-001F and U+007F-009F, Zl = U+2028, Zp = U+2029) so the cleaning
// does not depend on Hermes' Unicode property tables. Same set; golden.json is byte-identical (npm run test:update-core).
const cleanNote = (s: string): string =>
  Array.from(s.normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, NOTE_MAX).join('');

/** Read the policy from the server as hostile input. Anything wrong: no policy (the app keeps the last good one and never blocks). The result is rebuilt field by field. */
export function parsePolicy(raw: unknown, platform: Platform): Result<VersionPolicy> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fail('shape');
  const o = raw as Record<string, unknown>;
  if (o.platform !== platform) return fail('platform');
  const latest = parseVersion(o.latest); if (!latest) return fail('latest');
  const min = parseVersion(o.minSupported); if (!min) return fail('min_supported');
  if (compareVersions(min, latest) > 0) return fail('min_above_latest');
  let recommended: string | null = null;
  if (o.recommended !== null && o.recommended !== undefined) {
    const r = parseVersion(o.recommended);
    if (!r || compareVersions(r, latest) > 0) return fail('recommended');
    recommended = o.recommended as string;
  }
  const blocked: string[] = [];
  if (o.blocked !== undefined) {
    if (!Array.isArray(o.blocked) || o.blocked.length > BLOCKED_MAX) return fail('blocked');
    for (const b of o.blocked) {
      const v = parseVersion(b);
      if (!v) return fail('blocked');
      if (compareVersions(v, latest) >= 0) return fail('blocked_latest');   // a blocked version must be older than the latest
      blocked.push(b as string);
    }
  }
  let nextMin: NextMin | null = null;
  if (o.nextMin !== null && o.nextMin !== undefined) {
    const n = o.nextMin as Record<string, unknown>;
    const v = parseVersion(n.version);
    if (!v || compareVersions(v, latest) > 0 || typeof n.after !== 'number' || !Number.isSafeInteger(n.after) || n.after < 0) return fail('next_min');
    nextMin = { version: n.version as string, after: n.after };
  }
  let minOs: string | null = null;
  if (o.minOs !== null && o.minOs !== undefined) { if (!parseVersion(o.minOs)) return fail('min_os'); minOs = o.minOs as string; }
  if (typeof o.rolloutPercent !== 'number' || !Number.isInteger(o.rolloutPercent) || o.rolloutPercent < 0 || o.rolloutPercent > 100) return fail('rollout');
  const notes: { [L in Lang]?: readonly string[] } = {};
  if (o.notes !== undefined) {
    if (typeof o.notes !== 'object' || o.notes === null || Array.isArray(o.notes)) return fail('notes');
    const n = o.notes as Record<string, unknown>;
    for (const l of LANGS) {
      const v = n[l];
      if (v === undefined) continue;
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) return fail('notes');
      const lines = (v as string[]).map(cleanNote).filter(x => x.length > 0).slice(0, NOTES_PER_LANG);
      if (lines.length) notes[l] = lines;
    }
  }
  return ok({ platform, latest: o.latest as string, recommended, minSupported: o.minSupported as string, blocked, nextMin, minOs, rolloutPercent: o.rolloutPercent, requireVersionHeader: o.requireVersionHeader === true, notes });
}

/** The "what's new" lines in the person's language, then English, then any other language. */
export function pickNotes(notes: Notes, lang: string): readonly string[] {
  const order: readonly string[] = [lang, 'en', ...LANGS];
  for (const l of order) {
    if (!(LANGS as readonly string[]).includes(l)) continue;
    const n = notes[l as Lang];
    if (n && n.length) return n;
  }
  return [];
}

// ───────────────────────── staged rollout ─────────────────────────
export const INSTALL_ID_RE = /^[A-Za-z0-9_-]{22}$/;
/** FNV-1a over the ASCII text "<installId>|<version>", then mod 100. The same install gets the same answer for one version, and a new version reshuffles. */
export function rolloutBucket(installId: string, version: string): number {
  let h = 0x811c9dc5;
  const s = `${installId}|${version}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h % 100;
}
export function inRollout(installId: string | null, version: string, percent: number): boolean {
  if (percent >= 100) return true;
  if (installId === null || !INSTALL_ID_RE.test(installId)) return false;
  return rolloutBucket(installId, version) < percent;
}

// ───────────────────────── the decision (mobile) ─────────────────────────
export interface Installed { readonly platform: Platform; readonly version: string; readonly osVersion: string | null; readonly installId: string | null }
/** Is the target version really available in this person's store? iOS: the store lookup. Android: Google Play says an update exists. Web: always "confirmed". */
export type StoreState = 'confirmed' | 'missing' | 'unknown';
export interface UpdateState {
  readonly snoozedVersion: string | null; readonly snoozeUntil: number; readonly snoozeCount: number;
  readonly skippedVersion: string | null; readonly lastSoftAt: number | null;
}
export const UPDATE_START: UpdateState = { snoozedVersion: null, snoozeUntil: 0, snoozeCount: 0, skippedVersion: null, lastSoftAt: null };
export interface Ctx { readonly now: number; readonly store: StoreState; readonly busy: boolean }
export type Level = 'none' | 'nudge' | 'soft' | 'force';
export type Reason = 'invalid_input' | 'up_to_date' | 'below_min' | 'blocked' | 'scheduled_min' | 'os_unsupported' | 'store_not_ready'
  | 'not_in_rollout' | 'recommended' | 'available' | 'snoozed' | 'skipped' | 'cooldown';
export interface Decision {
  readonly level: Level; readonly reason: Reason; readonly target: string | null;
  readonly canUpdate: boolean;           // false: show the explanation, not an Update button
  readonly canSkip: boolean; readonly canSnooze: boolean;
  readonly deadline: number | null;      // a pre-announced date after which the update becomes required
  readonly defer: boolean;               // the person is busy (recording, uploading, typing): wait, then show
}
export const SOFT_COOLDOWN_MS = 12 * HOUR;
export const MAX_SNOOZE_MS = 7 * DAY;
export const SNOOZE_MS: readonly number[] = [DAY, 3 * DAY, 7 * DAY];

const none = (reason: Reason): Decision => ({ level: 'none', reason, target: null, canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false });

/** One answer to "should this person be asked to update, and how hard?" Fail open: bad input never blocks anybody. */
export function decideUpdate(inst: Installed, policy: VersionPolicy, state: UpdateState, ctx: Ctx): Decision {
  const cur = parseVersion(inst.version), latest = parseVersion(policy.latest), min = parseVersion(policy.minSupported);
  if (!cur || !latest || !min || inst.platform !== policy.platform || !Number.isFinite(ctx.now)) return none('invalid_input');
  const next = policy.nextMin ? parseVersion(policy.nextMin.version) : null;
  const nextActive = next !== null && policy.nextMin!.after <= ctx.now;
  const blocked = policy.blocked.some(b => { const v = parseVersion(b); return v !== null && compareVersions(v, cur) === 0; });
  const belowMin = compareVersions(cur, min) < 0;
  const belowNext = nextActive && compareVersions(cur, next!) < 0;
  const must = blocked || belowMin || belowNext;
  if (compareVersions(cur, latest) >= 0) return none(must ? 'invalid_input' : 'up_to_date');

  const os = parseVersion(inst.osVersion), minOs = parseVersion(policy.minOs);
  const canUpdate = !(os && minOs && compareVersions(os, minOs) < 0);
  const mk = (level: Level, reason: Reason, o: Partial<Decision> = {}): Decision =>
    ({ level, reason, target: policy.latest, canUpdate, canSkip: false, canSnooze: false, deadline: null, defer: ctx.busy, ...o });

  if (must) {
    if (!canUpdate) return mk('force', 'os_unsupported');
    if (inst.platform !== 'web' && ctx.store === 'missing') return mk('force', 'store_not_ready', { canUpdate: false });
    return mk('force', blocked ? 'blocked' : belowMin ? 'below_min' : 'scheduled_min');
  }
  if (!canUpdate) return none('os_unsupported');
  if (!inRollout(inst.installId, policy.latest, policy.rolloutPercent)) return none('not_in_rollout');
  if (inst.platform !== 'web' && ctx.store !== 'confirmed') return none('store_not_ready');

  const rec = parseVersion(policy.recommended);
  const deadline = next !== null && compareVersions(cur, next) < 0 ?   // (an active deadline below `next` was already forced above)
    policy.nextMin!.after : null;
  const soft = (rec !== null && compareVersions(cur, rec) < 0) || deadline !== null;
  if (!soft && state.skippedVersion === policy.latest) return none('skipped');
  const left = state.snoozeUntil - ctx.now;
  if (state.snoozedVersion === policy.latest && left > 0 && left <= MAX_SNOOZE_MS) return none('snoozed');
  const since = state.lastSoftAt === null ? Infinity : ctx.now - state.lastSoftAt;
  if (soft && since >= 0 && since < SOFT_COOLDOWN_MS) return none('cooldown');
  return mk(soft ? 'soft' : 'nudge', soft ? 'recommended' : 'available', { canSkip: !soft, canSnooze: true, deadline });
}

/** The person tapped "Later" (or closed the sheet). 1 day, then 3, then 7. A new target version starts again. A near deadline shortens it, but never below 1 hour. */
export function afterLater(state: UpdateState, version: string, now: number, deadline: number | null): UpdateState {
  const count = state.snoozedVersion === version ? state.snoozeCount : 0;
  let ms = SNOOZE_MS[Math.min(count, SNOOZE_MS.length - 1)]!;
  if (deadline !== null) ms = Math.max(HOUR, Math.min(ms, deadline - DAY - now));
  return { ...state, snoozedVersion: version, snoozeCount: count + 1, snoozeUntil: now + ms };
}
export const afterSkip = (state: UpdateState, version: string): UpdateState => ({ ...state, skippedVersion: version });
export const afterSoftShown = (state: UpdateState, now: number): UpdateState => ({ ...state, lastSoftAt: now });

// ───────────────────────── when to ask the server ─────────────────────────
export type CheckTrigger = 'launch' | 'foreground' | 'manual' | 'api_upgrade_required';
export const CHECK_MIN_MS: Readonly<Record<CheckTrigger, number>> = { launch: HOUR, foreground: 6 * HOUR, manual: 0, api_upgrade_required: 0 };
export function shouldCheckPolicy(trigger: CheckTrigger, lastCheckedAt: number | null, now: number): boolean {
  if (lastCheckedAt === null || lastCheckedAt > now) return true;
  return now - lastCheckedAt >= CHECK_MIN_MS[trigger];
}

// ───────────────────────── the server says no to old clients ─────────────────────────
export type Gate = { readonly allow: true } | { readonly allow: false; readonly code: 'upgrade_required'; readonly minVersion: string };
/** Run on every API request that carries the X-App-Version header. Answer HTTP 426 with code upgrade_required when allow is false. */
export function serverGate(clientVersion: string | null | undefined, policy: VersionPolicy, now: number): Gate {
  const v = parseVersion(clientVersion);
  const min = parseVersion(policy.minSupported)!;
  const next = policy.nextMin ? parseVersion(policy.nextMin.version) : null;
  const nextActive = next !== null && policy.nextMin!.after <= now;
  const effective = nextActive && compareVersions(next!, min) > 0 ? policy.nextMin!.version : policy.minSupported;
  if (!v) return policy.requireVersionHeader ? { allow: false, code: 'upgrade_required', minVersion: effective } : { allow: true };
  if (policy.blocked.some(b => { const x = parseVersion(b); return x !== null && compareVersions(x, v) === 0; })) return { allow: false, code: 'upgrade_required', minVersion: policy.latest };
  if (compareVersions(v, parseVersion(effective)!) < 0) return { allow: false, code: 'upgrade_required', minVersion: effective };
  return { allow: true };
}

// ───────────────────────── store links and Android flows ─────────────────────────
export interface StoreIds { readonly appleId: string; readonly androidPackage: string }
/** The app builds store links itself from its own ids. A link sent by the server is never opened. */
export function storeLink(platform: Platform, ids: StoreIds): Result<{ readonly primary: string; readonly fallback: string }> {
  if (platform === 'ios') {
    if (!/^\d{6,12}$/.test(ids.appleId)) return fail('bad_apple_id');
    return ok({ primary: `itms-apps://apps.apple.com/app/id${ids.appleId}`, fallback: `https://apps.apple.com/app/id${ids.appleId}` });
  }
  if (platform === 'android') {
    if (ids.androidPackage.length > 150 || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(ids.androidPackage)) return fail('bad_package');
    return ok({ primary: `market://details?id=${ids.androidPackage}`, fallback: `https://play.google.com/store/apps/details?id=${ids.androidPackage}` });
  }
  return fail('no_store');
}
export interface PlayInfo { readonly immediateAllowed: boolean; readonly flexibleAllowed: boolean }
export type AndroidFlow = 'none' | 'immediate' | 'flexible' | 'store';
/** Which Google Play in-app flow to start. Play's own priority number is not read: the server policy is the single source of truth. A soft sheet never uses the blocking flow. */
export function androidFlow(level: Level, play: PlayInfo): AndroidFlow {
  if (level === 'none') return 'none';
  if (level === 'force') return play.immediateAllowed ? 'immediate' : play.flexibleAllowed ? 'flexible' : 'store';
  return play.flexibleAllowed ? 'flexible' : 'store';
}

// ───────────────────────── web ─────────────────────────
export interface WebVersion { readonly build: number; readonly minBuild: number }
/** version.json: two whole numbers. build = the deployed build number, minBuild = the oldest build allowed to keep running. */
export function parseWebVersion(raw: unknown): Result<WebVersion> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fail('shape');
  const o = raw as Record<string, unknown>;
  const okInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  if (!okInt(o.build)) return fail('build');
  if (!okInt(o.minBuild) || o.minBuild > o.build) return fail('min_build');
  return ok({ build: o.build, minBuild: o.minBuild });
}
export interface WebState { readonly snoozedBuild: number | null; readonly snoozeUntil: number }
export interface WebCtx { readonly now: number; readonly busy: boolean; readonly hidden: boolean }
export interface WebDecision { readonly level: 'none' | 'soft' | 'force'; readonly reason: 'invalid_input' | 'up_to_date' | 'below_min' | 'available' | 'snoozed'; readonly target: number | null; readonly defer: boolean }
export const WEB_UPDATE_START: WebState = { snoozedBuild: null, snoozeUntil: 0 };
export const WEB_SNOOZE_MS = HOUR;
export const WEB_POLL_MIN_MS = 5 * 60_000;
export function decideWebUpdate(current: number, latest: WebVersion, state: WebState, ctx: WebCtx): WebDecision {
  const bad = (n: number) => !Number.isSafeInteger(n) || n < 0;
  if (bad(current) || bad(latest.build) || bad(latest.minBuild) || !Number.isFinite(ctx.now)) return { level: 'none', reason: 'invalid_input', target: null, defer: false };
  if (current >= latest.build) return { level: 'none', reason: 'up_to_date', target: null, defer: false };
  const defer = ctx.busy || ctx.hidden;
  if (current < latest.minBuild) return { level: 'force', reason: 'below_min', target: latest.build, defer };
  const left = state.snoozeUntil - ctx.now;
  if (state.snoozedBuild === latest.build && left > 0 && left <= WEB_SNOOZE_MS) return { level: 'none', reason: 'snoozed', target: null, defer: false };
  return { level: 'soft', reason: 'available', target: latest.build, defer };
}
export const afterWebLater = (build: number, now: number): WebState => ({ snoozedBuild: build, snoozeUntil: now + WEB_SNOOZE_MS });
/** Poll version.json only while the tab is visible, and not more often than every 5 minutes. */
export function shouldPollWeb(lastPolledAt: number | null, now: number, visible: boolean): boolean {
  if (!visible) return false;
  if (lastPolledAt === null || lastPolledAt > now) return true;
  return now - lastPolledAt >= WEB_POLL_MIN_MS;
}
export const CHUNK_RELOAD_GAP_MS = 5 * 60_000;
/** A page chunk failed to load after a deploy. Reload once on our own; a second failure within 5 minutes (or a busy person) gets the update prompt instead. This stops reload loops. */
export function chunkErrorAction(lastReloadAt: number | null, now: number, busy: boolean): 'reload' | 'prompt' {
  if (busy) return 'prompt';
  if (lastReloadAt === null || lastReloadAt > now || now - lastReloadAt >= CHUNK_RELOAD_GAP_MS) return 'reload';
  return 'prompt';
}
