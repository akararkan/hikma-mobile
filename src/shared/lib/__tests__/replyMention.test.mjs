// Reply drafts start with "@username" of the person answered. Run: node --test src/shared/lib/__tests__/replyMention.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { opensWithMention, replyDisplayText, withReplyMention, withoutReplyMention } from '../replyMention.ts'

test('tapping Reply puts "@username " first', () => {
  assert.equal(withReplyMention('', 'sara'), '@sara ')
  assert.equal(withReplyMention('great point', 'sara'), '@sara great point')
})

test('never doubles it, in any case', () => {
  assert.equal(withReplyMention('@sara ', 'sara'), '@sara ')
  assert.equal(withReplyMention('@Sara thanks', 'sara'), '@Sara thanks')
  assert.equal(withReplyMention('@sara', 'sara'), '@sara ')
})

test('a longer name that only starts the same is not the same person', () => {
  assert.equal(withReplyMention('@sarah hi', 'sara'), '@sara @sarah hi')
  assert.equal(opensWithMention('@sarah hi', 'sara'), false)
})

test('moving to another comment swaps the name and keeps what was typed', () => {
  assert.equal(withReplyMention('@sara agreed', 'omar', 'sara'), '@omar agreed')
  assert.equal(withReplyMention('@sara ', 'omar', 'sara'), '@omar ')
})

test('cancelling removes only the added name', () => {
  assert.equal(withoutReplyMention('@sara ', 'sara'), '')
  assert.equal(withoutReplyMention('@sara see you', 'sara'), 'see you')
  assert.equal(withoutReplyMention('see you @sara', 'sara'), 'see you @sara')
})

test('a deleted account (blank handle) leaves the draft alone', () => {
  assert.equal(withReplyMention('hello', ''), 'hello')
  assert.equal(withReplyMention('hello', null), 'hello')
  assert.equal(withoutReplyMention('hello', undefined), 'hello')
})

test('a handle given with its @ works the same', () => {
  assert.equal(withReplyMention('', '@sara'), '@sara ')
})

test('display: a reply that already names the person is shown as written; an older one gets the name once', () => {
  assert.equal(replyDisplayText('@sara thanks', 'sara'), '@sara thanks')
  assert.equal(replyDisplayText('thanks', 'sara'), '@sara thanks')
  assert.equal(replyDisplayText('thanks', null), 'thanks')
})
