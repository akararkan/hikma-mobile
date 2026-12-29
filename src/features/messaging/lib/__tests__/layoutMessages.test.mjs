// Brief §16.1 / §27.1 — layoutMessages, message status, day pill. Run: npm run test:chat
import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutMessages, localDayKey, DEFAULT_GROUP_GAP_MS } from '../layoutMessages.ts'
import { deriveStatus, idAtLeast, seenByCount } from '../messageStatus.ts'
import { dayPillLabel, daysBetween } from '../dayPill.ts'
import { emojiCount, isEmojiOnly, shouldCollapse, textDirection } from '../messageText.ts'
import { messageA11yLabel, spokenDuration } from '../a11yLabel.ts'

const MIN = 60_000
const T0 = Date.UTC(2026, 11, 22, 10, 0, 0)         // 2026-12-22 10:00 UTC
// A deterministic UTC day key so the tests do not depend on the machine's time zone.
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10)
const O = (extra = {}) => ({ meId: 'me', isGroup: false, groupGapMs: DEFAULT_GROUP_GAP_MS, dayKey: utcDay, ...extra })
const m = (id, senderId, at, kind = 'user') => ({ id, senderId, createdAt: at, kind })
const pos = (rows) => rows.map(r => r.position)

/* ---------------- positions ---------------- */

const POSITION_CASES = [
  ['single message', [m('1', 'a', T0)], ['single']],
  ['two from one sender', [m('1', 'a', T0), m('2', 'a', T0 + MIN)], ['first', 'last']],
  ['three from one sender', [m('1', 'a', T0), m('2', 'a', T0 + MIN), m('3', 'a', T0 + 2 * MIN)], ['first', 'middle', 'last']],
  ['four from one sender', [1, 2, 3, 4].map(i => m(String(i), 'a', T0 + i * MIN)), ['first', 'middle', 'middle', 'last']],
  ['different senders', [m('1', 'a', T0), m('2', 'b', T0 + MIN)], ['single', 'single']],
  ['sender change splits a run', [m('1', 'a', T0), m('2', 'a', T0 + MIN), m('3', 'b', T0 + 2 * MIN), m('4', 'b', T0 + 3 * MIN)], ['first', 'last', 'first', 'last']],
  ['alternating senders', [m('1', 'a', T0), m('2', 'b', T0 + MIN), m('3', 'a', T0 + 2 * MIN)], ['single', 'single', 'single']],
  ['gap exactly at the limit still groups', [m('1', 'a', T0), m('2', 'a', T0 + 5 * MIN)], ['first', 'last']],
  ['gap one ms over the limit splits', [m('1', 'a', T0), m('2', 'a', T0 + 5 * MIN + 1)], ['single', 'single']],
  ['a long pause splits, then regroups', [m('1', 'a', T0), m('2', 'a', T0 + 30 * MIN), m('3', 'a', T0 + 31 * MIN)], ['single', 'first', 'last']],
  ['system message in the middle breaks the run', [m('1', 'a', T0), m('2', 'a', T0 + MIN, 'system'), m('3', 'a', T0 + 2 * MIN)], ['single', 'single', 'single']],
  ['two system messages never group', [m('1', 'x', T0, 'system'), m('2', 'x', T0 + MIN, 'system')], ['single', 'single']],
  ['system first then a user pair', [m('1', 'x', T0, 'system'), m('2', 'a', T0 + MIN), m('3', 'a', T0 + 2 * MIN)], ['single', 'first', 'last']],
  ['same sender across midnight splits', [m('1', 'a', Date.UTC(2026, 11, 22, 23, 59, 0)), m('2', 'a', Date.UTC(2026, 11, 23, 0, 1, 0))], ['single', 'single']],
  ['just before and just after midnight, same side', [m('1', 'a', Date.UTC(2026, 11, 22, 23, 58, 0)), m('2', 'a', Date.UTC(2026, 11, 22, 23, 59, 0)), m('3', 'a', Date.UTC(2026, 11, 23, 0, 0, 30))], ['first', 'last', 'single']],
  ['my own messages group like anyone else', [m('1', 'me', T0), m('2', 'me', T0 + MIN)], ['first', 'last']],
  ['empty input', [], []],
]
for (const [name, input, expected] of POSITION_CASES) {
  test(`position: ${name}`, () => assert.deepEqual(pos(layoutMessages(input, O())), expected))
}

test('one output row per input message, in order, message object preserved', () => {
  const input = [m('1', 'a', T0), m('2', 'b', T0 + MIN), m('3', 'a', T0 + 2 * MIN)]
  const rows = layoutMessages(input, O())
  assert.equal(rows.length, 3)
  rows.forEach((r, i) => assert.equal(r.message, input[i]))
})

test('does not mutate its input', () => {
  const input = Object.freeze([Object.freeze(m('1', 'a', T0)), Object.freeze(m('2', 'a', T0 + MIN))])
  assert.doesNotThrow(() => layoutMessages(input, O()))
})

test('a custom groupGapMs is honoured', () => {
  const input = [m('1', 'a', T0), m('2', 'a', T0 + 2 * MIN)]
  assert.deepEqual(pos(layoutMessages(input, O({ groupGapMs: MIN }))), ['single', 'single'])
  assert.deepEqual(pos(layoutMessages(input, O({ groupGapMs: 3 * MIN }))), ['first', 'last'])
})

/* ---------------- date separators ---------------- */

test('date separator: first message always, then only when the local day changes', () => {
  const rows = layoutMessages([
    m('1', 'a', Date.UTC(2026, 11, 22, 9)), m('2', 'a', Date.UTC(2026, 11, 22, 18)),
    m('3', 'b', Date.UTC(2026, 11, 23, 8)), m('4', 'b', Date.UTC(2026, 11, 23, 9)),
  ], O({ groupGapMs: 24 * 60 * MIN }))
  assert.deepEqual(rows.map(r => r.showDateSeparator), [true, false, true, false])
})

test('date separator follows the INJECTED day key (time zone handled by the caller)', () => {
  // 23:30 UTC on the 22nd is already the 23rd in UTC+2: a +2 dayKey must put them on different days.
  const plus2 = (ms) => new Date(ms + 2 * 60 * MIN).toISOString().slice(0, 10)
  const input = [m('1', 'a', Date.UTC(2026, 11, 22, 21, 0)), m('2', 'a', Date.UTC(2026, 11, 22, 22, 30))]
  assert.deepEqual(layoutMessages(input, O()).map(r => r.showDateSeparator), [true, false])
  assert.deepEqual(layoutMessages(input, O({ dayKey: plus2 })).map(r => r.showDateSeparator), [true, true])
})

test('a system message in the middle of a day does not add a separator', () => {
  const rows = layoutMessages([m('1', 'a', T0), m('2', 'x', T0 + MIN, 'system'), m('3', 'a', T0 + 2 * MIN)], O())
  assert.deepEqual(rows.map(r => r.showDateSeparator), [true, false, false])
})

/* ---------------- sender name / avatar / time ---------------- */

test('1:1 chat: no names and no avatars, ever', () => {
  const rows = layoutMessages([m('1', 'a', T0), m('2', 'a', T0 + MIN), m('3', 'b', T0 + 2 * MIN)], O({ isGroup: false }))
  assert.ok(rows.every(r => !r.showSenderName && !r.showAvatar))
})

test('group chat: name on the FIRST of a received run, avatar on the LAST', () => {
  const rows = layoutMessages([1, 2, 3].map(i => m(String(i), 'a', T0 + i * MIN)), O({ isGroup: true }))
  assert.deepEqual(rows.map(r => r.showSenderName), [true, false, false])
  assert.deepEqual(rows.map(r => r.showAvatar), [false, false, true])
})

test('group chat: a single received message shows both name and avatar', () => {
  const [r] = layoutMessages([m('1', 'a', T0)], O({ isGroup: true }))
  assert.equal(r.showSenderName, true)
  assert.equal(r.showAvatar, true)
})

test('group chat: my own messages never show a name or avatar', () => {
  const rows = layoutMessages([m('1', 'me', T0), m('2', 'me', T0 + MIN)], O({ isGroup: true }))
  assert.ok(rows.every(r => !r.showSenderName && !r.showAvatar))
})

test('group chat: system rows never show a name or avatar', () => {
  const [r] = layoutMessages([m('1', 'x', T0, 'system')], O({ isGroup: true }))
  assert.equal(r.showSenderName, false)
  assert.equal(r.showAvatar, false)
})

test('group chat: two senders interleaved each get name + avatar', () => {
  const rows = layoutMessages([m('1', 'a', T0), m('2', 'b', T0 + MIN), m('3', 'a', T0 + 2 * MIN)], O({ isGroup: true }))
  assert.ok(rows.every(r => r.showSenderName && r.showAvatar))
})

test('time sits on the LAST message of a group only', () => {
  const rows = layoutMessages([1, 2, 3].map(i => m(String(i), 'a', T0 + i * MIN)), O())
  assert.deepEqual(rows.map(r => r.showTime), [false, false, true])
})

test('system messages never show a time', () => {
  const [r] = layoutMessages([m('1', 'x', T0, 'system')], O())
  assert.equal(r.showTime, false)
})

test('a message just after a system row starts a new group and shows its time', () => {
  const rows = layoutMessages([m('1', 'a', T0), m('2', 'x', T0 + MIN, 'system'), m('3', 'a', T0 + 2 * MIN)], O())
  assert.deepEqual(rows.map(r => r.showTime), [true, false, true])
})

test('localDayKey formats YYYY-MM-DD with zero padding', () => {
  assert.match(localDayKey(Date.now()), /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(localDayKey(new Date(2026, 0, 5, 12).getTime()), '2026-01-05')
})

/* ---------------- status from cursors ---------------- */

const STATUS_CASES = [
  ['failed wins over everything', { id: 5, failed: true, pending: true }, { peerRead: 9, peerDelivered: 9 }, 'failed'],
  ['pending is sending', { id: 'tmp-1', pending: true }, { peerRead: 9, peerDelivered: 9 }, 'sending'],
  ['no cursors yet is sent', { id: 5 }, { peerRead: null, peerDelivered: null }, 'sent'],
  ['delivered cursor reached it', { id: 5 }, { peerRead: 3, peerDelivered: 5 }, 'delivered'],
  ['read cursor reached it', { id: 5 }, { peerRead: 5, peerDelivered: 5 }, 'read'],
  ['read cursor past it', { id: 5 }, { peerRead: 9, peerDelivered: 9 }, 'read'],
  ['read cursor behind it', { id: 5 }, { peerRead: 4, peerDelivered: 4 }, 'sent'],
  ['read receipts off hides read, keeps delivered', { id: 5 }, { peerRead: 9, peerDelivered: 9, readReceiptsOff: true }, 'delivered'],
  ['string ids compare numerically (10 > 9)', { id: '9' }, { peerRead: '10', peerDelivered: '10' }, 'read'],
]
for (const [name, msg, cur, expected] of STATUS_CASES) {
  test(`status: ${name}`, () => assert.equal(deriveStatus(msg, cur), expected))
}

test('idAtLeast: non-numeric ids fall back to length then text, never throw', () => {
  assert.equal(idAtLeast('b', 'a'), true)
  assert.equal(idAtLeast('a', 'b'), false)
  assert.equal(idAtLeast('aa', 'b'), true)
})

test('seenByCount counts member cursors that passed the message', () => {
  assert.equal(seenByCount(10, [10, 12, 9, null, undefined, '']), 2)
  assert.equal(seenByCount(10, []), 0)
})

/* ---------------- day pill ---------------- */

const NAMES = {
  today: 'Today', yesterday: 'Yesterday',
  weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  fullDate: (d) => `D${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
}
const NOW = new Date(2026, 11, 22, 15, 0).getTime()           // Tue 22 Dec 2026, local time
const at = (daysAgo, h = 9) => new Date(2026, 11, 22 - daysAgo, h).getTime()

test('day pill: today / yesterday / weekday for 2–6 days / full date from 7', () => {
  assert.equal(dayPillLabel(at(0), NOW, NAMES), 'Today')
  assert.equal(dayPillLabel(at(0, 0), NOW, NAMES), 'Today')
  assert.equal(dayPillLabel(at(1, 23), NOW, NAMES), 'Yesterday')
  assert.equal(dayPillLabel(at(2), NOW, NAMES), 'Sun')          // 20 Dec 2026 is a Sunday
  assert.equal(dayPillLabel(at(6), NOW, NAMES), 'Wed')          // 16 Dec 2026
  assert.equal(dayPillLabel(at(7), NOW, NAMES), 'D2026-12-15')
  assert.equal(dayPillLabel(at(400), NOW, NAMES).startsWith('D'), true)
})

test('day pill: a future device clock never says "in 2 days"', () => {
  assert.equal(dayPillLabel(NOW + 3 * 86_400_000, NOW, NAMES), 'Today')
})

test('daysBetween counts calendar days across a DST change', () => {
  assert.equal(daysBetween(new Date(2026, 2, 28, 12), new Date(2026, 2, 30, 1)), 2)
})

/* ---------------- message text rules (§17) ---------------- */

test('emoji-only: 1–3 emojis get no bubble', () => {
  for (const [text, n] of [['😀', 1], ['😀😀', 2], ['😀 😀 😀', 3], ['👨‍👩‍👧', 1], ['🇮🇶', 1], ['👍🏽', 1], ['❤️', 1], ['1️⃣', 1], ['🇮🇶🇹🇷', 2]]) {
    assert.equal(emojiCount(text), n, text)
    assert.equal(isEmojiOnly(text), true, text)
  }
})

test('emoji-only: more than 3, text, digits, empty and mixed content use a normal bubble', () => {
  assert.equal(isEmojiOnly('😀😀😀😀'), false)
  assert.equal(emojiCount('😀😀😀😀'), 4)
  for (const bad of ['hi 😀', '😀!', '12', 'a', '', '   ', null, undefined, 'سلام 😀']) assert.equal(isEmojiOnly(bad), false, String(bad))
  assert.equal(isEmojiOnly('😀😀😀😀', 5), true)
})

test('read more: short text never collapses; long text or many lines does', () => {
  assert.equal(shouldCollapse('hello'), false)
  assert.equal(shouldCollapse('x'.repeat(639)), false)
  assert.equal(shouldCollapse('x'.repeat(641)), true)
  assert.equal(shouldCollapse(Array.from({ length: 13 }, (_, i) => `line number ${i} with some padding text here`).join('\n')), true)
  assert.equal(shouldCollapse(Array.from({ length: 12 }, (_, i) => `l${i}`).join('\n')), false)
  assert.equal(shouldCollapse(null), false)
})

test('per-message direction comes from the first strong character', () => {
  assert.equal(textDirection('Hello'), 'ltr')
  assert.equal(textDirection('سلام عليكم'), 'rtl')
  assert.equal(textDirection('سڵاو، چۆنی؟'), 'rtl')                 // Sorani letters ڵ ۆ
  assert.equal(textDirection('123 hello'), 'ltr')                   // digits are not strong
  assert.equal(textDirection('😀 سلام'), 'rtl')
  assert.equal(textDirection('123'), 'auto')
  assert.equal(textDirection('Aryan: سلام'), 'ltr')                 // a Latin name first = an LTR message
})

test('accessibility label: one string, in order, empty pieces dropped', () => {
  assert.equal(messageA11yLabel({ sender: 'Hawre', time: '10:32', content: 'photo', reactions: '2 reactions', status: 'read' }), 'Hawre, 10:32, photo, 2 reactions, read')
  assert.equal(messageA11yLabel({ sender: 'You', time: '10:33', content: 'See you soon', reactions: null, status: '' }), 'You, 10:33, See you soon')
  assert.equal(messageA11yLabel({ sender: 'A', time: '1', content: 'x', flags: ['forwarded', 'edited'] }), 'A, 1, x, forwarded, edited')
  assert.equal(messageA11yLabel({ sender: 'ئا', time: '١٠:٣٢', content: 'وێنە' }, '، '), 'ئا، ١٠:٣٢، وێنە')
})

test('voice messages announce their duration as m:ss', () => {
  assert.equal(spokenDuration(74), '1:14'); assert.equal(spokenDuration(5), '0:05'); assert.equal(spokenDuration(0), '0:00'); assert.equal(spokenDuration(null), '0:00')
})
