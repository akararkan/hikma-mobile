// The per-message permission matrix: the server's edit and delete-for-everyone windows (15 min / 48 h —
// backend GroupProperties) and the admin rule. Run: node --test src/features/messaging/lib/__tests__/messageRights.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { MESSAGE_WINDOWS, withinWindow } from '../chatLimits.ts'
import { messageRights } from '../../components/permissions.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0)
const ago = (ms) => new Date(NOW - ms).toISOString()

const dm = { isGroup: false }
const group = (myRole = 'MEMBER') => ({ isGroup: true, myRole })
const msg = (senderId, sentMsAgo, extra = {}) => ({ id: '42', senderId, type: 'TEXT', body: 'hi', createdAt: ago(sentMsAgo), ...extra })

test('the windows are the server defaults: edit 15 minutes, delete for everyone 48 hours', () => {
  assert.equal(MESSAGE_WINDOWS.editMs, 15 * MIN)
  assert.equal(MESSAGE_WINDOWS.deleteForEveryoneMs, 48 * HOUR)
})

test('withinWindow: the boundary is inside, one millisecond past is out, an unknown time is left to the server', () => {
  const at = NOW - 15 * MIN
  assert.equal(withinWindow(at, 15 * MIN, NOW), true)
  assert.equal(withinWindow(at - 1, 15 * MIN, NOW), false)
  assert.equal(withinWindow(new Date(at).toISOString(), 15 * MIN, NOW), true)
  assert.equal(withinWindow(null, 15 * MIN, NOW), true)
  assert.equal(withinWindow('not a date', 15 * MIN, NOW), true)
  assert.equal(withinWindow(at - HOUR, 0, NOW), true, '0 = unlimited, as on the server')
})

test('edit: your own text message for 15 minutes, then gone from the menu', () => {
  assert.equal(messageRights(dm, msg('me', 14 * MIN), 'me', NOW).edit, true)
  assert.equal(messageRights(dm, msg('me', 15 * MIN), 'me', NOW).edit, true)
  assert.equal(messageRights(dm, msg('me', 16 * MIN), 'me', NOW).edit, false)
  assert.equal(messageRights(dm, msg('them', 1 * MIN), 'me', NOW).edit, false, 'never someone else\'s')
  assert.equal(messageRights(dm, msg('me', 1 * MIN, { type: 'IMAGE' }), 'me', NOW).edit, false, 'text only')
  assert.equal(messageRights(dm, msg('me', 1 * MIN, { createdAt: undefined, sentAt: ago(20 * MIN) }), 'me', NOW).edit, false, 'sentAt is read when createdAt is absent')
  assert.equal(messageRights(dm, msg('me', 1 * MIN, { createdAt: null }), 'me', NOW).edit, true, 'no timestamp: the server decides')
})

test('delete for everyone: your own message for 48 hours; delete for me is never time-bound', () => {
  const fresh = messageRights(dm, msg('me', 47 * HOUR), 'me', NOW)
  assert.equal(fresh.deleteForEveryone, true)
  const old = messageRights(dm, msg('me', 49 * HOUR), 'me', NOW)
  assert.equal(old.deleteForEveryone, false)
  assert.equal(old.deleteForMe, true)
})

test('group admins: someone else\'s message at any age; their OWN message is bound by the sender window', () => {
  assert.equal(messageRights(group('ADMIN'), msg('them', 30 * 24 * HOUR), 'me', NOW).deleteForEveryone, true)
  assert.equal(messageRights(group('OWNER'), msg('them', 30 * 24 * HOUR), 'me', NOW).deleteForEveryone, true)
  assert.equal(messageRights(group('ADMIN'), msg('me', 49 * HOUR), 'me', NOW).deleteForEveryone, false)
  assert.equal(messageRights(group('MEMBER'), msg('them', 1 * MIN), 'me', NOW).deleteForEveryone, false)
  assert.equal(messageRights(dm, msg('them', 1 * MIN), 'me', NOW).deleteForEveryone, false, 'no admins in a direct chat')
})

test('pending, deleted and system rows offer neither', () => {
  assert.equal(messageRights(dm, msg('me', 1 * MIN, { id: 't-1' }), 'me', NOW).edit, false)
  assert.equal(messageRights(dm, msg('me', 1 * MIN, { id: 't-1' }), 'me', NOW).deleteForEveryone, false)
  assert.equal(messageRights(dm, msg('me', 1 * MIN, { deleted: true }), 'me', NOW).deleteForEveryone, false)
  assert.equal(messageRights(group('OWNER'), msg('me', 1 * MIN, { isSystem: true }), 'me', NOW).deleteForMe, false)
})
