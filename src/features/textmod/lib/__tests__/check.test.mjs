import test from 'node:test'
import assert from 'node:assert/strict'
import { checkText, readOutcome, ALLOW, CHECK_BUDGET_MS, SPINNER_AFTER_MS, FIELD_DEBOUNCE_MS, isCheckSurface } from '../check.ts'

const ok = (o = {}) => async () => ({ decisionId: 'd1', action: 'nudge', messageKey: null, supportCard: false, appealable: false, ...o })
const throwing = (status, code) => async () => { throw Object.assign(new Error('x'), { status, code }) }
const never = () => new Promise(() => {})

test('the budget numbers are the brief: 700 ms to answer, spinner after 1 s, names re-checked after 600 ms', () => {
  assert.equal(CHECK_BUDGET_MS, 700); assert.equal(SPINNER_AFTER_MS, 1000); assert.equal(FIELD_DEBOUNCE_MS, 600)
})

test('a nudge answer is read as a nudge, field by field', async () => {
  const r = await checkText({ surface: 'comment', text: 'hello there' }, ok({ supportCard: true, appealable: true }))
  assert.deepEqual(r, { action: 'nudge', messageKey: null, supportCard: true, appealable: true, decisionId: 'd1', failedOpen: false })
})

test('FAIL OPEN: every error becomes allow, none rejects (timeout, 429, 401, 403, 404, 500, network)', async () => {
  for (const [status, code] of [[429, 'RATE_LIMITED'], [401, null], [403, null], [404, null], [500, null], [0, 'CLIENT_TIMEOUT'], [undefined, null]]) {
    const r = await checkText({ surface: 'comment', text: 'hello there' }, throwing(status, code))
    assert.equal(r.action, 'allow', `status ${status}`)
    assert.equal(r.failedOpen, true)
  }
})

test('FAIL OPEN: a check slower than the budget gives allow and aborts the call', async () => {
  let aborted = false
  const t0 = Date.now()
  const r = await checkText({ surface: 'comment', text: 'hello there' }, (b, o) => { o.signal.addEventListener('abort', () => { aborted = true }); return never() }, 40)
  assert.equal(r.action, 'allow'); assert.equal(r.failedOpen, true); assert.equal(aborted, true)
  assert.ok(Date.now() - t0 < 500)
})

test('FAIL OPEN: a broken or odd body is allow, an unknown action is never a block', async () => {
  for (const body of [null, undefined, 'x', 5, {}, { action: 'explode' }, { action: 7 }, []]) {
    assert.equal((await checkText({ surface: 'comment', text: 'hi there' }, async () => body)).action, 'allow')
  }
  assert.equal(readOutcome({ action: 'ESCALATE' }).action, 'block')     // an old server's word reads as block
})

test('limit, hold and block answers are carried as they are (the write decides again)', async () => {
  for (const action of ['allow', 'limit', 'hold', 'block']) {
    assert.equal((await checkText({ surface: 'caption', text: 'some words' }, ok({ action }))).action, action)
  }
})

test('empty text, too-long text and surfaces that are not checked never call the server', async () => {
  let calls = 0
  const t = async () => { calls++; return { action: 'nudge' } }
  for (const input of [
    { surface: 'comment', text: '   ' }, { surface: 'comment', text: '\u200b\u200c' },
    { surface: 'comment', text: 'x'.repeat(6001) }, { surface: 'chat', text: 'hello' }, { surface: 'search', text: 'hello' }, { surface: 'post', text: 'hello' },
  ]) assert.deepEqual(await checkText(input, t), ALLOW)
  assert.equal(calls, 0)
  assert.equal(isCheckSurface('chat'), false); assert.equal(isCheckSurface('display_name'), true)
})

test('the body sent is prepared text with surface, parentId and lang only when present', async () => {
  let seen
  await checkText({ surface: 'reply', text: '  hello\u200b world  ', parentId: 42, lang: 'ckb' }, async (b) => { seen = b; return { action: 'allow' } })
  assert.deepEqual(seen, { surface: 'reply', text: 'hello world', parentId: '42', lang: 'ckb' })
  await checkText({ surface: 'bio', text: 'hi there' }, async (b) => { seen = b; return { action: 'allow' } })
  assert.deepEqual(Object.keys(seen).sort(), ['surface', 'text'])
})

test('the transport receives a signal and the same budget as its deadline', async () => {
  let opts
  await checkText({ surface: 'comment', text: 'hello' }, async (b, o) => { opts = o; return { action: 'allow' } })
  assert.equal(opts.deadlineMs, 700); assert.ok(opts.signal instanceof AbortSignal)
})

test('a transport that throws synchronously still fails open', async () => {
  const r = await checkText({ surface: 'comment', text: 'hello' }, () => { throw new Error('boom') })
  assert.equal(r.action, 'allow')
})
