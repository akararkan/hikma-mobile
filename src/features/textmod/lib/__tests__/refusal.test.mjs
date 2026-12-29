import test from 'node:test'
import assert from 'node:assert/strict'
import { textRefusal, heldWrite, refusalText } from '../refusal.ts'
import { moderationText, isBlocked } from '../../../moderation/services/moderationLabels.js'

const err = (status, code, message, payload) => Object.assign(new Error(message || code), { name: 'ApiError', status, code, message, payload })

test('BLOCK with message and key: our own string for the key, appeal data carried', () => {
  const e = err(400, 'CONTENT_REJECTED', 'English fallback from the server', { messageKey: 'mod.block', decisionId: 'd9', appealable: true })
  const r = textRefusal(e)
  assert.equal(r.text, "This text can't be posted. You can change it and try again.")
  assert.deepEqual([r.key, r.appealable, r.decisionId, r.isName], ['mod.block', true, 'd9', false])
  assert.equal(moderationText(e), r.text)
})

test('BLOCK without message: the key still gives the words (and no raw code is ever shown)', () => {
  const e = err(400, 'CONTENT_REJECTED', undefined, { messageKey: 'mod.block', decisionId: 'd9', appealable: false })
  assert.equal(textRefusal(e).text, "This text can't be posted. You can change it and try again.")
  assert.equal(textRefusal(e).appealable, false)
  assert.notEqual(textRefusal(e).text, 'CONTENT_REJECTED')
})

test('BLOCK from an old server (no key, with message): the server sentence is shown verbatim', () => {
  const e = err(400, 'CONTENT_REJECTED', 'This content was blocked.', {})
  assert.equal(textRefusal(e).text, 'This content was blocked.')
  assert.equal(moderationText(e), 'This content was blocked.')
  assert.equal(textRefusal(e).appealable, false)
})

test('BLOCK with neither key nor message: the generic block line', () => {
  const e = err(400, 'CONTENT_REJECTED', undefined, null)
  assert.equal(textRefusal(e).text, "This text can't be posted. You can change it and try again.")
})

test('a name block says "choose another" and offers no appeal', () => {
  const e = err(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.blockName', decisionId: 'd2', appealable: true })
  const r = textRefusal(e)
  assert.equal(r.isName, true); assert.equal(r.appealable, false)
  assert.equal(r.text, "This name can't be used. Please choose another.")
})

test('appealable needs both the flag and a decision id; escalate-style answers (appealable false) never offer it', () => {
  assert.equal(textRefusal(err(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.block', appealable: true })).appealable, false)
  assert.equal(textRefusal(err(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.block', decisionId: 'd', appealable: false })).appealable, false)
})

test('other errors are not a text block', () => {
  for (const e of [err(500, 'INTERNAL', 'x'), err(429, 'RATE_LIMITED', 'x'), err(400, 'VALIDATION', 'x'), null, undefined]) {
    assert.equal(textRefusal(e), null); assert.equal(refusalText(e), null)
  }
  assert.equal(isBlocked(err(400, 'CONTENT_REJECTED')), true)
})

test('a message key this app does not know is ignored (the server message is used)', () => {
  const e = err(400, 'CONTENT_REJECTED', 'Server words', { messageKey: 'mod.somethingNew' })
  assert.equal(textRefusal(e).text, 'Server words')
})

test('HELD: held:true is detected on a raw body and on an adapted row; a normal row is not', () => {
  assert.deepEqual(heldWrite({ id: 1, held: true, decisionId: 'd3', messageKey: 'mod.hold', moderationStatus: 'PENDING_REVIEW' }),
    { held: true, decisionId: 'd3', text: 'We are checking this. It will appear if it follows our rules.' })
  assert.equal(heldWrite({ id: 1, moderationStatus: 'PENDING_REVIEW' }), null)     // not the v2 marker: the old badge path handles it
  for (const v of [null, undefined, 'x', 5, { held: 'true' }, { held: false }]) assert.equal(heldWrite(v), null)
})

test('moderationText never shows the raw code: a block whose message is just the code gets the generic line', () => {
  const bare = err(400, 'CONTENT_REJECTED', 'CONTENT_REJECTED', {})
  assert.notEqual(moderationText(bare), 'CONTENT_REJECTED')
  assert.ok(moderationText(bare).length > 20)
  const review = err(503, 'CONTENT_UNDER_REVIEW', 'CONTENT_UNDER_REVIEW', {})
  assert.notEqual(moderationText(review), 'CONTENT_UNDER_REVIEW')
})
