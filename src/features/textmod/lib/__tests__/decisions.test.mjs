import test from 'node:test'
import assert from 'node:assert/strict'
import { surfaceKey, actionKey, appealLineKey, canAppeal, appealErrorKey, clampNote, APPEAL_NOTE_MAX } from '../decisions.ts'
import { mt } from '../../strings.ts'

test('every surface and action maps to a real string; escalate reads as a block (the author is never told)', () => {
  for (const s of ['username', 'display_name', 'tag', 'bio', 'caption', 'comment', 'reply', 'other']) assert.ok(mt('en', surfaceKey(s)))
  assert.equal(actionKey('escalate'), actionKey('block'))
  assert.equal(actionKey('nonsense'), 'mod.actionOther')
})

test('the appeal line is the plain answer, nothing more', () => {
  assert.equal(mt('en', appealLineKey('overturned')), 'We looked again and restored it.')
  assert.equal(mt('en', appealLineKey('upheld')), 'We looked again and our decision stays.')
  assert.equal(mt('en', appealLineKey('open')), 'A person is taking a look.')
  assert.equal(appealLineKey(null), null)
  assert.equal(appealLineKey('open', 'mod.appealUpheld'), 'mod.appealUpheld')
})

test('"Ask for a review" only when the server allows it and no appeal exists', () => {
  assert.equal(canAppeal({ appealable: true, appealStatus: null }), true)
  assert.equal(canAppeal({ appealable: true, appealStatus: 'open' }), false)
  assert.equal(canAppeal({ appealable: false, appealStatus: null }), false)
})

test('appeal errors: 409 you already asked, 404 cannot be reviewed, anything else try again; never the server text', () => {
  assert.equal(appealErrorKey({ status: 409, message: 'raw' }), 'mod.appealExists')
  assert.equal(appealErrorKey({ status: 404 }), 'mod.appealGone')
  assert.equal(appealErrorKey({ status: 500 }), 'mod.appealFailed')
  assert.equal(appealErrorKey(null), 'mod.appealFailed')
})

test('the note is cut at 500 characters (code points, an emoji counts one)', () => {
  assert.equal(Array.from(clampNote('a'.repeat(600))).length, APPEAL_NOTE_MAX)
  assert.equal(Array.from(clampNote('\u{1F600}'.repeat(600))).length, APPEAL_NOTE_MAX)
  assert.equal(clampNote('short'), 'short')
})

import { isNoRoute } from '../decisions.ts'
test('an older server (404 / 405 on my-decisions) is "nothing here", other failures are failures', () => {
  assert.equal(isNoRoute({ status: 404 }), true)
  assert.equal(isNoRoute({ status: 405 }), true)
  assert.equal(isNoRoute({ status: 500 }), false)
  assert.equal(isNoRoute(null), false)
})
