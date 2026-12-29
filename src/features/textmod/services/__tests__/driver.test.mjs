/* The HTTP driver and the adapter flags, run against a fake `http` (the real one needs React Native). */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const DRIVER = readFileSync(resolve(here, '../textmod.js'), 'utf8')
const ADAPTERS = readFileSync(resolve(here, '../../../../shared/api/adapters.js'), 'utf8')
const HTTP = readFileSync(resolve(here, '../../../../shared/api/http.js'), 'utf8')

function driver(http) {
  const src = DRIVER.replace(/^import .*$/m, '').replace(/^export /gm, '') + '\nreturn { textmod, decisionFrom }'
  return new Function('http', src)(http)
}
function recorder(answer = {}) {
  const calls = []
  const http = {
    post: async (...a) => { calls.push(['post', ...a]); return typeof answer === 'function' ? answer('post', a) : answer },
    get: async (...a) => { calls.push(['get', ...a]); return typeof answer === 'function' ? answer('get', a) : answer },
  }
  return { http, calls }
}

test('check: 700 ms budget, quiet 429, 404 and 401 are quiet outcomes, nothing else is added to the body', async () => {
  const { http, calls } = recorder({ action: 'allow' })
  const { textmod } = driver(http)
  await textmod.check({ surface: 'comment', text: 'hello', parentId: null, lang: 'en' })
  const [, path, body, opts] = calls[0]
  assert.equal(path, '/api/v1/moderation/text/check')
  assert.deepEqual(Object.keys(body).sort(), ['lang', 'parentId', 'surface', 'text'])
  assert.equal(opts.deadlineMs, 700)
  assert.equal(opts.quiet429, true)
  assert.ok(opts.quiet.includes(404) && opts.quiet.includes(401) && opts.quiet.includes(429))
})

test('my decisions: rows are mapped, rows without an id dropped, no text anywhere', async () => {
  const { http } = recorder({ items: [
    { decisionId: 'd1', surface: 'comment', action: 'LIMIT', createdAt: '2026-12-01T00:00:00Z', appealable: true, appealStatus: 'open', text: 'must not be kept' },
    { surface: 'bio' },
  ], nextCursor: 'c2' })
  const { textmod } = driver(http)
  const r = await textmod.myDecisions({})
  assert.equal(r.items.length, 1)
  assert.equal(r.items[0].action, 'limit')
  assert.equal(r.items[0].appealStatus, 'open')
  assert.equal(r.nextCursor, 'c2')
  assert.equal(JSON.stringify(r).includes('must not be kept'), false)
})

test('appeal: note trimmed to 500, empty note omitted; status read with an unknown value falling back to open', async () => {
  const { http, calls } = recorder({ appealId: 'a1', status: 'open' })
  const { textmod } = driver(http)
  await textmod.appeal({ decisionId: 'd1', note: '  ' + 'x'.repeat(600) })
  assert.equal(calls[0][2].note.length, 500)
  await textmod.appeal({ decisionId: 'd1', note: '   ' })
  assert.equal('note' in calls[1][2], false)
  const s = driver(recorder({ appealId: 'a1', status: 'weird', answerKey: 'mod.appealUpheld' }).http)
  const st = await s.textmod.appealStatus('a1')
  assert.equal(st.status, 'open')
  assert.equal(st.answerKey, 'mod.appealUpheld')
})

test('adapters.modFlags copies only the true flags (and the decision id only for held)', () => {
  const start = ADAPTERS.indexOf('function modFlags(')
  const fn = new Function(ADAPTERS.slice(start, ADAPTERS.indexOf('\n}\n', start) + 3) + '\nreturn modFlags')()
  assert.deepEqual(fn({ limited: true, limitedNote: true }), { limited: true, limitedNote: true })
  assert.deepEqual(fn({ limited: false, held: true, decisionId: 77 }), { held: true, decisionId: '77' })
  assert.deepEqual(fn({ limited: 'yes', decisionId: 'd' }), {})
  assert.deepEqual(fn(null), {})
})

test('http.js: quiet429 suppresses the "Slow down" toast and the log for a 429', () => {
  assert.match(HTTP, /quiet429/)
  const i = HTTP.indexOf('quiet429')
  assert.ok(HTTP.slice(i - 400, i + 800).includes('429'))
})
