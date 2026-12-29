// BF1 chat extras: view-once status, draft merge, group events. Run: node --test src/features/messaging/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewOnceStatusOf, markViewOnce } from '../viewOnce.ts'
import { newerDraft } from '../draftMerge.ts'
import { answersFor, countsLine } from '../groupEvents.ts'

test('view-once: recipient sees AVAILABLE / OPENED / EXPIRED; sender sees SENT / OPENED', () => {
  assert.equal(viewOnceStatusOf({ attachmentId: 'a1', viewOnceStatus: 'AVAILABLE' }, false), 'AVAILABLE')
  assert.equal(viewOnceStatusOf({ attachmentId: 'a2', viewOnceStatus: 'OPENED' }, false), 'OPENED')
  assert.equal(viewOnceStatusOf({ attachmentId: 'a3', viewOnceStatus: 'EXPIRED' }, false), 'EXPIRED')
  assert.equal(viewOnceStatusOf({ attachmentId: 'a4', viewOnceStatus: null }, false), 'AVAILABLE')
  assert.equal(viewOnceStatusOf({ attachmentId: 'a5', viewOnceStatus: 'SENT' }, true), 'SENT')
  assert.equal(viewOnceStatusOf({ attachmentId: 'a6', viewOnceStatus: 'OPENED' }, true), 'OPENED')
})

test('view-once: a local open sticks until the server agrees', () => {
  const m = { attachmentId: 'b1', viewOnceStatus: 'AVAILABLE' }
  markViewOnce('b1', 'OPENED')
  assert.equal(viewOnceStatusOf(m, false), 'OPENED')
  markViewOnce(null, 'EXPIRED')                         // no id: nothing to remember
  assert.equal(viewOnceStatusOf({ attachmentId: null, viewOnceStatus: null }, false), 'AVAILABLE')
})

test('drafts: the newer side wins; an empty server body keeps the local draft', () => {
  const local = { body: 'mine', updatedAt: Date.parse('2026-12-20T10:00:00Z') }
  assert.deepEqual(newerDraft(local, { body: 'server', updatedAt: '2026-12-20T09:00:00Z' }), { body: 'mine', source: 'local' })
  assert.deepEqual(newerDraft(local, { body: 'server', updatedAt: '2026-12-20T11:00:00Z' }), { body: 'server', source: 'server' })
  assert.deepEqual(newerDraft(local, { body: '', updatedAt: null }), { body: 'mine', source: 'local' })
  assert.deepEqual(newerDraft(null, { body: 'server', updatedAt: 'not a date' }), { body: 'server', source: 'server' })
  assert.equal(newerDraft(null, null), null)
})

test('events: answers per kind and the counts line', () => {
  assert.deepEqual(answersFor('EVENT').map(a => a.value), ['GOING', 'MAYBE', 'NOT_GOING'])
  assert.deepEqual(answersFor('MEETING_POINT').map(a => a.value), ['CONFIRMED', 'NOT_GOING'])
  assert.equal(countsLine({ kind: 'EVENT', counts: { GOING: 4, MAYBE: 1 } }), '4 going · 1 maybe')
  assert.equal(countsLine({ kind: 'EVENT', counts: {} }), '0 going · 0 maybe')
  assert.equal(countsLine({ kind: 'MEETING_POINT', counts: { CONFIRMED: 7 } }), '7 confirmed')
})
