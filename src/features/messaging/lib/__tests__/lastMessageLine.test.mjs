// The chat list's line for a deleted newest message. Run: node --test src/features/messaging/lib/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { deletedLastLine } from '../lastMessageLine.ts'

const ME = 'u-me', PEER = 'u-peer'

test('a message that is not deleted gets no deleted line', () => {
  assert.equal(deletedLastLine({ lastMessageId: '9', lastMessagePreview: 'hello', lastMessageSenderId: PEER }, ME), null)
})

test('my own message deleted for everyone reads "You deleted this message"', () => {
  assert.equal(deletedLastLine({ lastMessageId: '9', lastMessagePreview: 'Message deleted', lastMessageSenderId: ME, lastMessageDeleted: true }, ME),
    'You deleted this message')
})

test("someone else's message deleted for everyone reads \"This message was deleted\"", () => {
  assert.equal(deletedLastLine({ lastMessageId: '9', lastMessagePreview: 'Message deleted', lastMessageSenderId: PEER, lastMessageDeleted: true }, ME),
    'This message was deleted')
})

test('a message I deleted just for me is shown as deleted by me, whoever sent it', () => {
  assert.equal(deletedLastLine({ lastMessageId: '9', lastMessagePreview: 'Message deleted', lastMessageSenderId: PEER, lastMessageDeletedForMe: true }, ME),
    'You deleted this message')
})

test('an older server: its placeholder with no known sender still reads as deleted', () => {
  assert.equal(deletedLastLine({ lastMessageId: '9', lastMessagePreview: 'Message deleted' }, ME), 'This message was deleted')
})

test('a real message whose text is "Message deleted" stays a message when its sender is known', () => {
  assert.equal(deletedLastLine({ lastMessageId: '9', lastMessagePreview: 'Message deleted', lastMessageSenderId: PEER }, ME), null)
})

test('an empty conversation has no deleted line', () => {
  assert.equal(deletedLastLine({ lastMessageId: null, lastMessagePreview: '', lastMessageDeleted: true }, ME), null)
})
