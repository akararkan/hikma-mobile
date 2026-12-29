import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceStatus, statusFromCursors, mergeMessages, findGaps, ActivityTracker, ActivitySender,
  albumLayout, reconnectDelay, emojiOnlyCount, regionToFlag, type Msg, type Status,
} from './chatCore.js';

const m = (clientId: string, o: Partial<Msg> = {}): Msg => ({ clientId, createdAt: 1, status: 'sending', ...o });

// ── status
test('status never goes backwards', () => {
  const order: Status[] = ['sending', 'sent', 'delivered', 'read'];
  for (let i = 0; i < order.length; i++) for (let j = 0; j < order.length; j++)
    assert.equal(advanceStatus(order[i]!, order[j]!), order[Math.max(i, j)]);
});
test('failed only from sending; retry and late ack leave failed', () => {
  assert.equal(advanceStatus('sending', 'failed'), 'failed');
  assert.equal(advanceStatus('sent', 'failed'), 'sent');
  assert.equal(advanceStatus('read', 'failed'), 'read');
  assert.equal(advanceStatus('failed', 'sending'), 'sending');
  assert.equal(advanceStatus('failed', 'sent'), 'sent');
});
test('statusFromCursors', () => {
  assert.equal(statusFromCursors(10, 5, 3), 'sent');
  assert.equal(statusFromCursors(5, 5, 3), 'delivered');
  assert.equal(statusFromCursors(3, 5, 3), 'read');
  assert.equal(statusFromCursors(NaN, 5, 3), 'sending');
});

// ── merge
test('merge: echo of my own message replaces the pending one, no duplicate', () => {
  const pending = [m('c1', { createdAt: 5 })];
  const out = mergeMessages(pending, [m('c1', { id: 's1', seq: 7, status: 'sent' })]);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.seq, 7);
  assert.equal(out[0]!.id, 's1');
  assert.equal(out[0]!.status, 'sent');
});
test('merge: a late "sent" cannot lower "read"', () => {
  const out = mergeMessages([m('c1', { seq: 1, status: 'read' })], [m('c1', { seq: 1, status: 'sent' })]);
  assert.equal(out[0]!.status, 'read');
});
test('merge: missing seq/id in the update never erases known ones', () => {
  const out = mergeMessages([m('c1', { id: 'a', seq: 3, status: 'sent' })], [m('c1', { status: 'delivered' })]);
  assert.equal(out[0]!.seq, 3);
  assert.equal(out[0]!.id, 'a');
  assert.equal(out[0]!.status, 'delivered');
});
test('merge: order is seq ascending, then pending by time', () => {
  const out = mergeMessages([m('p2', { createdAt: 9 }), m('p1', { createdAt: 8 })],
    [m('b', { seq: 2, status: 'sent' }), m('a', { seq: 1, status: 'sent' })]);
  assert.deepEqual(out.map(x => x.clientId), ['a', 'b', 'p1', 'p2']);
});
test('merge: does not mutate its inputs', () => {
  const ex = Object.freeze([Object.freeze(m('x'))]);
  const inc = Object.freeze([Object.freeze(m('y', { seq: 1, status: 'sent' }))]);
  assert.equal(mergeMessages(ex, inc).length, 2);
  assert.equal(ex.length, 1);
});
test('findGaps', () => {
  assert.deepEqual(findGaps([1, 2, 3]), []);
  assert.deepEqual(findGaps([1, 4, 5, 9]), [[2, 3], [6, 8]]);
  assert.deepEqual(findGaps([9, 1, 1, 4]), [[2, 3], [5, 8]]);
  assert.deepEqual(findGaps([1, 3]), [[2, 2]]);   // a single missing message is a gap
  assert.deepEqual(findGaps([]), []);
  assert.deepEqual(findGaps([5]), []);
});

// ── activity
test('tracker: expires after the TTL', () => {
  const t = new ActivityTracker(6000);
  t.set('a', 'typing', 1000);
  assert.ok(t.summary(6999));
  assert.equal(t.summary(7000), null);
});
test('tracker: refresh keeps it alive; clear removes it at once', () => {
  const t = new ActivityTracker(6000);
  t.set('a', 'typing', 0); t.set('a', 'typing', 5000);
  assert.ok(t.summary(9000));
  t.clear('a');
  assert.equal(t.summary(9000), null);
});
test('tracker: group shows 2 names and a count, newest first', () => {
  const t = new ActivityTracker();
  t.set('a', 'typing', 1); t.set('b', 'typing', 2); t.set('c', 'typing', 3); t.set('d', 'typing', 4);
  const s = t.summary(10)!;
  assert.deepEqual(s.userIds, ['d', 'c']);
  assert.equal(s.extra, 2);
});
test('tracker: same kind keeps the kind; mixed kinds fall back to typing', () => {
  const t = new ActivityTracker();
  t.set('a', 'recording_voice', 1); t.set('b', 'recording_voice', 2);
  assert.equal(t.summary(3)!.kind, 'recording_voice');
  t.set('c', 'uploading_photo', 3);
  assert.equal(t.summary(4)!.kind, 'typing');
});
test('sender: throttles, resends on kind change, stop reports once', () => {
  const s = new ActivitySender(3000);
  assert.equal(s.shouldSend('typing', 0), true);
  assert.equal(s.shouldSend('typing', 1000), false);
  assert.equal(s.shouldSend('typing', 3000), true);
  assert.equal(s.shouldSend('recording_voice', 3100), true);
  assert.equal(s.stop(), true);
  assert.equal(s.stop(), false);
  assert.equal(s.shouldSend('typing', 3200), true);
});

// ── album
test('album layouts 1..6', () => {
  const sums = [1, 2, 3, 4, 5, 6].map(n => albumLayout(n).rows.flat().length);
  assert.deepEqual(sums, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(albumLayout(3).rows, [[1], [1, 1]]);
  assert.equal(albumLayout(6).overflow, 0);
});
test('album: more than 6 shows +N that counts the covered tile too', () => {
  assert.equal(albumLayout(7).visible, 6);
  assert.equal(albumLayout(7).overflow, 2);
  assert.equal(albumLayout(10).overflow, 5);
});
test('album: bad counts are empty', () => {
  assert.deepEqual(albumLayout(0), { rows: [], visible: 0, overflow: 0 });
  assert.deepEqual(albumLayout(2.5), { rows: [], visible: 0, overflow: 0 });
});
test('album: returned rows are copies', () => {
  const a = albumLayout(2); a.rows[0]!.push(9);
  assert.deepEqual(albumLayout(2).rows, [[1, 1]]);
});

// ── backoff
test('backoff: grows, is capped, stays within [d/2, d]', () => {
  assert.equal(reconnectDelay(0, () => 0), 250);
  assert.equal(reconnectDelay(0, () => 1), 500);
  assert.equal(reconnectDelay(3, () => 1), 4000);
  assert.equal(reconnectDelay(20, () => 1), 30000);
  assert.equal(reconnectDelay(20, () => 0), 15000);
  assert.equal(reconnectDelay(NaN, () => 1), 500);
  assert.equal(reconnectDelay(-4, () => 1), 500);
  assert.equal(reconnectDelay(2, () => 7), 2000);
});

// ── emoji
test('emojiOnlyCount: plain, spaces, mixed text, empty', () => {
  assert.equal(emojiOnlyCount('😀'), 1);
  assert.equal(emojiOnlyCount('😀 😀😀'), 3);
  assert.equal(emojiOnlyCount('hi 😀'), 0);
  assert.equal(emojiOnlyCount(''), 0);
  assert.equal(emojiOnlyCount('   '), 0);
});
test('emojiOnlyCount: flags, family, skin tone, keycap count as one each', () => {
  assert.equal(emojiOnlyCount('\u{1F1EE}\u{1F1F6}'), 1);                              // 🇮🇶
  assert.equal(emojiOnlyCount('\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'), 1); // England tag flag
  assert.equal(emojiOnlyCount('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'), 1);
  assert.equal(emojiOnlyCount('\u{1F44D}\u{1F3FD}'), 1);
  assert.equal(emojiOnlyCount('1\uFE0F\u20E3'), 1);
});
test('emojiOnlyCount: digits, ©, Arabic and Kurdish letters are not emoji', () => {
  assert.equal(emojiOnlyCount('123'), 0);
  assert.equal(emojiOnlyCount('©'), 0);
  assert.equal(emojiOnlyCount('سلاو'), 0);
  assert.equal(emojiOnlyCount('ڕێ 😀'), 0);
});
test('regionToFlag', () => {
  assert.equal(regionToFlag('IQ'), '\u{1F1EE}\u{1F1F6}');
  assert.equal(regionToFlag('iq'), '\u{1F1EE}\u{1F1F6}');
  assert.equal(regionToFlag('IQQ'), null);
  assert.equal(regionToFlag('1Q'), null);
  assert.equal(regionToFlag(''), null);
});
