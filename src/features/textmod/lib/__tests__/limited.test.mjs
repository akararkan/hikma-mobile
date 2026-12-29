import test from 'node:test'
import assert from 'node:assert/strict'
import { limitedView, previewText, chatBubbleView } from '../limited.ts'

test('a text the server did not limit is drawn as it is', () => {
  for (const f of [{}, { limited: false }, { limited: null, mine: true }, { limitedNote: true }]) assert.deepEqual(limitedView(f, false), { mode: 'plain' })
})

test('READER: limited text is a cover until Show, then plain (and the cover never holds the text)', () => {
  assert.deepEqual(limitedView({ limited: true, mine: false }, false), { mode: 'cover' })
  assert.deepEqual(limitedView({ limited: true, mine: false }, true), { mode: 'plain' })
  assert.deepEqual(limitedView({ limited: true }, false), { mode: 'cover' })      // unknown viewer is a reader
})

test('AUTHOR: sees their own text with the note, whether or not Show was pressed', () => {
  assert.deepEqual(limitedView({ limited: true, mine: true, limitedNote: true }, false), { mode: 'author', note: true })
  assert.deepEqual(limitedView({ limited: true, mine: true }, true), { mode: 'author', note: true })
})

test('previews (notification, banner, rail, suggestion) are generic when limited or held', () => {
  assert.equal(previewText({ limited: true }, 'secret words', 'New message'), 'New message')
  assert.equal(previewText({ held: true }, 'secret words', 'New message'), 'New message')
  assert.equal(previewText({}, 'plain words', 'New message'), 'plain words')
})

test('CHAT: the recipient sees a cover, the sender sees the message with a quiet hint only for the nudge', () => {
  assert.deepEqual(chatBubbleView({ limited: true, mine: false }, false), { mode: 'cover' })
  assert.deepEqual(chatBubbleView({ limited: true, mine: false }, true), { mode: 'plain', hint: false })
  assert.deepEqual(chatBubbleView({ limited: true, mine: true }, false), { mode: 'plain', hint: false })
  assert.deepEqual(chatBubbleView({ mine: true, hint: 'mod.nudgeSent' }, false), { mode: 'plain', hint: true })
  assert.deepEqual(chatBubbleView({ mine: false, hint: 'mod.nudgeSent' }, false), { mode: 'plain', hint: false })
  assert.deepEqual(chatBubbleView({ mine: true, hint: 'something.else' }, false), { mode: 'plain', hint: false })
})
