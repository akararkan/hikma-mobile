// chatCore.ts — pure chat logic shared by the mobile app, the web/desktop app and tests.
// No React, React Native, WebSocket or Firebase imports on purpose.
// Copied from docs/chat/BRIEF.md Appendix A. One syntax-only change: the two constructor parameter
// properties are spelled as plain fields, so Node can run this file directly (type stripping).

// ───────────────────────── 1. Message status ─────────────────────────
export type Status = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';
const RANK: Record<Status, number> = { sending: 0, failed: 0, sent: 1, delivered: 2, read: 3 };

/** A status never goes backwards. 'failed' only comes from 'sending'. A failed message can retry or be acked late. */
export function advanceStatus(cur: Status, next: Status): Status {
  if (next === 'failed') return cur === 'sending' ? 'failed' : cur;
  if (cur === 'failed') return next; // retry ('sending') or a late server ack
  return RANK[next] > RANK[cur] ? next : cur;
}

/** Status of one of MY messages from the other side's cursors. In a group pass the MIN cursor over members. */
export function statusFromCursors(seq: number, lastDeliveredSeq: number, lastReadSeq: number): Status {
  if (!Number.isFinite(seq)) return 'sending';
  if (seq <= lastReadSeq) return 'read';
  if (seq <= lastDeliveredSeq) return 'delivered';
  return 'sent';
}

// ───────────────────────── 2. Merge, order, gaps ─────────────────────────
export interface Msg {
  readonly clientId: string;          // made by the sender; the server echoes it back
  readonly id?: string | null;        // server id
  readonly seq?: number | null;       // per-conversation order from the server
  readonly createdAt: number;         // ms; used only to order messages that have no seq yet
  readonly status: Status;
  readonly [k: string]: unknown;
}

/** Merge incoming messages into the list: de-duplicate by clientId, keep the newest facts, order by seq (pending last). */
export function mergeMessages(existing: readonly Msg[], incoming: readonly Msg[]): Msg[] {
  const byClient = new Map<string, Msg>();
  for (const m of existing) byClient.set(m.clientId, m);
  for (const m of incoming) {
    const old = byClient.get(m.clientId);
    if (!old) { byClient.set(m.clientId, m); continue; }
    byClient.set(m.clientId, {
      ...old, ...m,
      seq: m.seq ?? old.seq ?? null,
      id: m.id ?? old.id ?? null,
      status: advanceStatus(old.status, m.status),
    });
  }
  return [...byClient.values()].sort((a, b) => {
    const as = a.seq ?? null, bs = b.seq ?? null;
    if (as !== null && bs !== null) return as - bs;
    if (as !== null) return -1;
    if (bs !== null) return 1;
    return a.createdAt - b.createdAt;
  });
}

/** Missing seq ranges between the smallest and the largest known seq. Ask the server for each range. */
export function findGaps(seqs: readonly number[]): Array<[number, number]> {
  const s = [...new Set(seqs.filter(n => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  const gaps: Array<[number, number]> = [];
  for (let i = 1; i < s.length; i++) {
    const prev = s[i - 1]!, cur = s[i]!;
    if (cur - prev > 1) gaps.push([prev + 1, cur - 1]);
  }
  return gaps;
}

// ───────────────────────── 3. Activity indicators (typing, recording, sending…) ─────────────────────────
export type ActivityKind =
  | 'typing' | 'recording_voice' | 'uploading_photo' | 'uploading_video' | 'uploading_file' | 'choosing_location';

export interface ActivitySummary { readonly userIds: string[]; readonly extra: number; readonly kind: ActivityKind }

export class ActivityTracker {
  private readonly items = new Map<string, { kind: ActivityKind; at: number }>();
  private readonly ttlMs: number;
  constructor(ttlMs: number = 6000) { this.ttlMs = ttlMs; }
  set(userId: string, kind: ActivityKind, now: number): void { this.items.set(userId, { kind, at: now }); }
  clear(userId: string): void { this.items.delete(userId); }
  private live(now: number): Array<[string, { kind: ActivityKind; at: number }]> {
    for (const [u, v] of this.items) if (now - v.at >= this.ttlMs) this.items.delete(u);
    return [...this.items.entries()].sort((a, b) => b[1].at - a[1].at);
  }
  /** Who is active now. Names shown: at most `maxNames`; the rest is a count. Mixed kinds fall back to 'typing'. */
  summary(now: number, maxNames = 2): ActivitySummary | null {
    const live = this.live(now);
    if (live.length === 0) return null;
    const kinds = new Set(live.map(([, v]) => v.kind));
    const kind: ActivityKind = kinds.size === 1 ? live[0]![1].kind : 'typing';
    const names = live.slice(0, Math.max(1, maxNames)).map(([u]) => u);
    return { userIds: names, extra: live.length - names.length, kind };
  }
}

/** Outgoing side: send when the kind changes or every `refreshMs`; never faster. */
export class ActivitySender {
  private last: { kind: ActivityKind; at: number } | null = null;
  private readonly refreshMs: number;
  constructor(refreshMs: number = 3000) { this.refreshMs = refreshMs; }
  shouldSend(kind: ActivityKind, now: number): boolean {
    if (!this.last || this.last.kind !== kind || now - this.last.at >= this.refreshMs) {
      this.last = { kind, at: now };
      return true;
    }
    return false;
  }
  /** Returns true when a "stopped" event must be sent (something was active). Call on send, blur, background, cancel. */
  stop(): boolean { const was = this.last !== null; this.last = null; return was; }
}

// ───────────────────────── 4. Album (many images/videos in one message) ─────────────────────────
export const ALBUM_MAX_VISIBLE = 6;
export interface AlbumLayout {
  readonly rows: number[][];   // each row lists tile weights (equal weights today)
  readonly visible: number;    // tiles drawn
  readonly overflow: number;   // number shown as "+N" on the last tile; 0 when none
}
const ROWS: Record<number, number[][]> = {
  1: [[1]], 2: [[1, 1]], 3: [[1], [1, 1]], 4: [[1, 1], [1, 1]], 5: [[1, 1], [1, 1, 1]], 6: [[1, 1, 1], [1, 1, 1]],
};
/** Layout for n items. With more than 6, the 6th tile shows "+N" where N counts item 6 and everything after it. */
export function albumLayout(n: number): AlbumLayout {
  if (!Number.isInteger(n) || n < 1) return { rows: [], visible: 0, overflow: 0 };
  const visible = Math.min(n, ALBUM_MAX_VISIBLE);
  return { rows: ROWS[visible]!.map(r => [...r]), visible, overflow: n > ALBUM_MAX_VISIBLE ? n - (ALBUM_MAX_VISIBLE - 1) : 0 };
}

// ───────────────────────── 5. Reconnect backoff ─────────────────────────
/** Exponential backoff with jitter. `random` is injected so tests are exact. Range: [d/2, d]. */
export function reconnectDelay(attempt: number, random: () => number = Math.random, baseMs = 500, capMs = 30000): number {
  const a = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  const d = Math.min(capMs, baseMs * 2 ** Math.min(a, 30));
  const r = Math.min(1, Math.max(0, random()));
  return Math.floor(d / 2 + r * (d / 2));
}

// ───────────────────────── 6. Emoji helpers ─────────────────────────
const RI = /^\p{Regional_Indicator}{2}$/u;
const KEYCAP = /^[0-9#*]\uFE0F?\u20E3$/u;
function isEmojiGrapheme(g: string): boolean {
  if (RI.test(g) || KEYCAP.test(g)) return true;
  if (!/\p{Extended_Pictographic}/u.test(g)) return false;
  // text-style symbols such as © ® ™ ✔ need an emoji selector, a modifier, a joiner, or emoji presentation
  return /\p{Emoji_Presentation}|\uFE0F|\u200D|\p{Emoji_Modifier}/u.test(g);
}
/** Number of emoji when the text is ONLY emoji and spaces; otherwise 0. Show 1 to 3 emoji large, without a bubble. */
export function emojiOnlyCount(text: string): number {
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let n = 0;
  for (const { segment } of seg.segment(text)) {
    if (/^\s+$/u.test(segment)) continue;
    if (!isEmojiGrapheme(segment)) return 0;
    n++;
  }
  return n;
}
/** Flag emoji from an ISO 3166-1 region code such as "IQ". Returns null for anything else. */
export function regionToFlag(code: string): string | null {
  if (!/^[A-Za-z]{2}$/.test(code)) return null;
  return [...code.toUpperCase()].map(c => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65)).join('');
}
