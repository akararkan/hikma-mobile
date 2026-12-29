/* chat.js pulls in React Native (storage, SSE, network), which node cannot load. The two pure pieces this feature
   touches are lifted out of the source text and run against stand-ins for the helpers they call. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chatBubbleView } from '../../lib/limited.ts'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = readFileSync(resolve(here, '../../../messaging/services/chat.js'), 'utf8')

function lift(startMarker) {
  const start = SRC.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} is in chat.js`)
  const end = SRC.indexOf('\n}\n', start)
  return SRC.slice(start, end + 3).replace(/^export /, '')
}
function make(name, helpers) {
  const body = lift(`function ${name}(`) + `\nreturn ${name}`
  return new Function(...Object.keys(helpers), body)(...Object.values(helpers))
}
const helpers = {
  mid: v => (v == null ? null : String(v)),
  authorFrom: a => ({ id: a.id, full: a.fullName || '' }),
  mediaFrom: m => m, pollFrom: () => null, locationFrom: () => null, contactFrom: () => null,
  timeAgo: () => 'now',
}
const msgFrom = make('msgFrom', helpers)
const adaptEvent = make('adaptEvent', { ...helpers, msgFrom })

test('chat.js registers message.updated with the onUpdated handler', () => {
  assert.match(SRC, /'message\.updated':\s+'onUpdated'/)
})

test('SSE message.updated adapts to {messageId, limited} and never carries text', () => {
  const e = adaptEvent('message.updated', { conversationId: 'c1', messageId: 123456789, limited: true, body: 'must not travel' })
  assert.deepEqual(e, { type: 'message.updated', conversationId: 'c1', messageId: '123456789', limited: true })
  assert.equal(adaptEvent('message.updated', { conversationId: 'c1', messageId: 1 }).limited, false)
})

test('msgFrom carries limited and hint only when the server set them', () => {
  const base = { messageId: '1', conversationId: 'c', senderId: 's', body: 'hello', type: 'TEXT' }
  const plain = msgFrom(base)
  assert.equal('limited' in plain, false)
  assert.equal('hint' in plain, false)
  assert.equal(msgFrom({ ...base, limited: true }).limited, true)
  assert.equal('limited' in msgFrom({ ...base, limited: false }), false)
  assert.equal(msgFrom({ ...base, hint: 'mod.nudgeSent' }).hint, 'mod.nudgeSent')
})

test('bubble: recipient gets the cover until Show; sender never; only the sender gets the hint', () => {
  assert.equal(chatBubbleView({ limited: true, mine: false }, false).mode, 'cover')
  assert.equal(chatBubbleView({ limited: true, mine: false }, true).mode, 'plain')
  assert.equal(chatBubbleView({ limited: true, mine: true }, false).mode, 'plain')
  assert.equal(chatBubbleView({ mine: true, hint: 'mod.nudgeSent' }, false).hint, true)
  assert.equal(chatBubbleView({ mine: false, hint: 'mod.nudgeSent' }, false).hint, false)
})

test('a reply quote of a limited message is marked limited and the quote line never carries its words', () => {
  const base = { messageId: '2', conversationId: 'c', senderId: 's', body: 'reply', type: 'TEXT' }
  const quoted = msgFrom({ ...base, replyTo: { messageId: '1', senderId: 'x', type: 'TEXT', snippet: 'secret words', limited: true } })
  assert.equal(quoted.replyTo.limited, true)
  assert.equal('limited' in msgFrom({ ...base, replyTo: { messageId: '1', snippet: 'ok' } }).replyTo, false)
})

test('the chat snippet helper (reply strip, pins, search rows) shows no words for a limited message', async () => {
  const { snippetOf } = await import('../../../messaging/components/format.ts')
  assert.equal(snippetOf({ body: 'secret words', limited: true }), 'This may be hurtful.')
  assert.equal(snippetOf({ body: 'plain words' }), 'plain words')
})
