/* The REAL transport (src/shared/api/http.js) against a scripted server.

   core.test.mjs proves the refresh rules as pure logic. This file proves they are WIRED: it loads the
   actual http.js, config.js, errors.js and guard.ts (native modules underneath are replaced by in-memory
   stand-ins — see support/rn-hooks.mjs) and counts what goes over the "wire".

   Gate checks covered (networking brief §7): 1 no credential in a URL, 4 refresh coordinated.
   Every token here is a made-up label ("A1", "R1"); the host is a reserved test name. No network is used.
   Run: npm run test:security */
import './support/rn-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.test'
globalThis.__DEV__ = false

const { http, refreshSession, takeSignedOutReason } = await import('@/shared/api/http.js')
const { session } = await import('@/shared/api/config.js')
const { on, AUTH_EXPIRED } = await import('@/shared/platform/appEvents.js')
const { isNetworkError, errorText } = await import('@/shared/api/errors.js')
const { streamAuth, mayAttachAuth, GUARD } = await import('@/shared/net/guard.ts')

const API = 'https://api.example.test'
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r }); return { promise, resolve } }
const tick = () => new Promise((r) => setImmediate(r))
const quiet = (t) => { t.mock.method(console, 'error', () => {}); t.mock.method(console, 'warn', () => {}) }

/** A scripted backend. `valid` is the only access token it accepts; `refresh` decides how /auth/refresh answers. */
function server({ refresh = 'ok' } = {}) {
  const s = {
    calls: [], valid: 'A1', storedRefresh: 'R1', n: 1, refresh,
    refreshGate: null,      // when set, /auth/refresh waits for it
    slowGate: null,         // when set, /api/v1/slow waits for it (the token is judged AFTER the wait)
    expired: 0,
    get refreshCalls() { return s.calls.filter((c) => c.path === '/api/v1/auth/refresh') },
    get apiCalls() { return s.calls.filter((c) => c.path !== '/api/v1/auth/refresh') },
  }
  session.setToken('A1'); session.setRefresh('R1'); session.setUser({ id: 'user-a' })
  globalThis.__keychainLocked = false
  takeSignedOutReason()
  const off = on(AUTH_EXPIRED, () => { s.expired += 1 })
  s.close = off

  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url)
    const headers = init.headers || {}
    const call = { url: String(url), host: u.host, path: u.pathname, method: init.method, auth: headers.Authorization ?? null, requestId: headers['X-Request-Id'] ?? null, body: init.body ?? null }
    s.calls.push(call)
    const aborted = () => new Promise((_, reject) => { init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))) })

    if (u.host !== 'api.example.test') return new Response('WEBVTT\n', { status: 200, headers: { 'content-type': 'text/vtt' } })

    if (u.pathname === '/api/v1/auth/refresh') {
      if (s.refreshGate) await s.refreshGate.promise
      if (s.refresh === 'hang') return aborted()
      if (s.refresh === 'network') throw new TypeError('Network request failed')
      if (s.refresh === '503') return new Response('upstream unavailable', { status: 503 })
      if (s.refresh === 'portal') return new Response('<html><body>Sign in to hotel Wi-Fi</body></html>', { status: 200, headers: { 'content-type': 'text/html' } })
      if (s.refresh === 'expired') return json(401, { errorCode: 'AUTH_REFRESH_TOKEN_EXPIRED', message: 'Refresh token expired' })
      if (s.refresh === 'reused') return json(401, { errorCode: 'AUTH_REFRESH_TOKEN_REUSED', message: 'Reuse detected' })
      const sent = JSON.parse(init.body || '{}').refreshToken
      if (sent !== s.storedRefresh) return json(401, { errorCode: 'AUTH_REFRESH_TOKEN_REUSED', message: 'Reuse detected' })
      s.n += 1; s.valid = `A${s.n}`; s.storedRefresh = `R${s.n}`
      return json(200, { accessToken: s.valid, refreshToken: s.storedRefresh, tokenType: 'Bearer', expiresIn: 3600 })
    }

    if (u.pathname === '/api/v1/portal') return new Response('<html><body>Sign in to hotel Wi-Fi</body></html>', { status: 200, headers: { 'content-type': 'text/html' } })
    if (u.pathname === '/api/v1/plain') return new Response('plain words', { status: 200, headers: { 'content-type': 'text/plain' } })
    if (u.pathname === '/api/v1/old') return json(426, { code: 'upgrade_required', minVersion: '1.5.0', message: 'Server words that must not be shown' })
    if (u.pathname === '/api/v1/boom') return new Response('bad gateway', { status: 502, headers: { 'X-Request-Id': 'srv-echo-12345678' } })
    if (u.pathname === '/api/v1/slow' && s.slowGate) await s.slowGate.promise
    if (call.auth !== `Bearer ${s.valid}`) return json(401, { errorCode: 'AUTH_TOKEN_EXPIRED', message: 'Access token expired' })
    return json(200, { ok: true, path: u.pathname, as: call.auth })
  }
  return s
}

test('§7.5 / edge 1 — 30 parallel 401s: ONE refresh call, 30 replays with the new token, 61 requests in all', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  s.valid = 'A0-rotated-elsewhere'                 // the server no longer accepts A1…
  s.refreshGate = deferred()
  const all = Array.from({ length: 30 }, (_, i) => http.get(`/api/v1/items/${i}`))
  await tick(); await tick()
  assert.equal(s.refreshCalls.length, 1, 'exactly one refresh in flight for 30 failed requests')
  s.refreshGate.resolve()
  const results = await Promise.all(all)
  assert.equal(results.every((r) => r.ok === true && r.as === 'Bearer A2'), true)
  assert.equal(s.refreshCalls.length, 1)
  assert.equal(s.apiCalls.length, 60, '30 first tries + 30 replays, no loop')
  assert.equal(JSON.parse(s.refreshCalls[0].body).refreshToken, 'R1')
  assert.deepEqual([session.getToken(), session.getRefresh()], ['A2', 'R2'], 'both halves of the rotated pair were stored')
  assert.equal(s.expired, 0)
})

test('§7.5 / edge 2 — a late 401 for a request signed with the OLD token is replayed without a second refresh', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  s.slowGate = deferred()
  const slow = http.get('/api/v1/slow')            // leaves with A1 and is held on the way
  await tick()
  s.valid = 'gone'                                 // A1 expires; another request notices and rotates
  assert.equal((await http.get('/api/v1/other')).as, 'Bearer A2')
  assert.equal(s.refreshCalls.length, 1)
  s.slowGate.resolve()                             // now the held request reaches the server, with A1 → 401
  assert.equal((await slow).as, 'Bearer A2')
  assert.equal(s.refreshCalls.length, 1, 'the refresh token was NOT rotated a second time')
  assert.equal(s.expired, 0)
})

test('§7.5 / edge 6 — refresh REJECTED with 10 waiters: signed out exactly once, with the right reason', async (t) => {
  quiet(t)
  const s = server({ refresh: 'expired' }); t.after(s.close)
  s.valid = 'gone'
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => http.get(`/api/v1/items/${i}`)))
  assert.equal(results.every((r) => r.status === 'rejected' && r.reason.status === 401), true)
  assert.equal(s.refreshCalls.length, 1)
  assert.equal(s.expired, 1, 'AUTH_EXPIRED fired once, not ten times')
  assert.deepEqual([session.getToken(), session.getRefresh(), session.isAuthed()], ['', '', false])
  assert.equal(takeSignedOutReason(), 'Your session expired. Please sign in again.')
})

test('token reuse detected by the server gets its own sign-out copy', async (t) => {
  quiet(t)
  const s = server({ refresh: 'reused' }); t.after(s.close)
  s.valid = 'gone'
  await assert.rejects(http.get('/api/v1/items/1'))
  assert.equal(s.expired, 1)
  assert.match(takeSignedOutReason(), /signed out of all devices/)
})

for (const [mode, label] of [['network', 'the network drops'], ['503', 'the server answers 503'], ['portal', 'a captive portal answers 200 with HTML']]) {
  test(`§7.5 / edge 5 — refresh UNREACHABLE (${label}): the user stays signed in`, async (t) => {
    quiet(t)
    const s = server({ refresh: mode }); t.after(s.close)
    s.valid = 'gone'
    const err = await http.get('/api/v1/items/1').then(() => null, (e) => e)
    assert.equal(err.code, 'CLIENT_REFRESH_UNREACHABLE')
    assert.equal(isNetworkError(err), true, 'screens show the connection copy, not "sign in"')
    assert.match(errorText(err), /Could not reach the server/)
    assert.equal(s.expired, 0, 'no sign-out')
    assert.deepEqual([session.getToken(), session.getRefresh(), session.isAuthed()], ['A1', 'R1', true], 'tokens untouched')
    /* When the server is reachable again the same session simply works. */
    s.refresh = 'ok'
    assert.equal((await http.get('/api/v1/items/1')).as, 'Bearer A2')
  })
}

test('edge 12 — a refresh that never answers is cut off at 15 s and counts as unreachable', async (t) => {
  quiet(t)
  const s = server({ refresh: 'hang' }); t.after(s.close)
  s.valid = 'gone'
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = http.get('/api/v1/items/1').then(() => null, (e) => e)
  for (let i = 0; i < 6 && s.refreshCalls.length === 0; i += 1) await tick()
  assert.equal(s.refreshCalls.length, 1)
  t.mock.timers.tick(15000)
  const err = await pending
  assert.equal(err.code, 'CLIENT_REFRESH_UNREACHABLE')
  assert.deepEqual([session.isAuthed(), s.expired], [true, 0])
})

test('§7.5 / edge 4 — logout while a refresh is in flight: its late answer writes nothing and announces nothing', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  s.valid = 'gone'
  s.refreshGate = deferred()
  const inFlight = http.get('/api/v1/items/1').then(() => 'ok', (e) => e)
  await tick(); await tick()
  assert.equal(s.refreshCalls.length, 1)
  session.clear()                                   // what auth.logout() does
  s.refreshGate.resolve()                           // the server rotates and answers — too late
  const outcome = await inFlight
  assert.equal(outcome.status, 401, 'the request fails; it is not replayed')
  assert.deepEqual([session.getToken(), session.getRefresh()], ['', ''], 'no token came back from the dead')
  assert.equal(s.expired, 0, 'a voluntary sign-out is not followed by "your session expired"')
  assert.equal(takeSignedOutReason(), null)
  assert.equal(s.apiCalls.length, 1)
})

test('edge 40 — a request from the previous session is never replayed under the next account', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  s.slowGate = deferred()
  const fromA = http.post('/api/v1/slow', { text: 'written by A' }).then(() => 'sent', (e) => e)
  await tick()
  session.clear()                                   // A signs out
  session.setToken('B1'); session.setRefresh('RB1') // B signs in on the same device
  s.valid = 'B1'
  s.slowGate.resolve()                              // A's request reaches the server now, with A1 → 401
  const outcome = await fromA
  assert.equal(outcome.status, 401)
  assert.equal(s.calls.filter((c) => c.path === '/api/v1/slow').length, 1, 'not sent again as B')
  assert.equal(s.refreshCalls.length, 0)
  assert.equal(session.getToken(), 'B1')
  assert.equal(s.expired, 0)
})

test('edge 9 — a locked keychain is not "no refresh token": nothing is sent, nobody is signed out', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  s.valid = 'gone'
  globalThis.__keychainLocked = true
  const err = await http.get('/api/v1/items/1').then(() => null, (e) => e)
  globalThis.__keychainLocked = false
  assert.equal(err.code, 'CLIENT_REFRESH_UNREACHABLE')
  assert.equal(s.refreshCalls.length, 0, 'an empty refresh body would have been answered with a sign-out')
  assert.deepEqual([session.isAuthed(), session.getRefresh(), s.expired], [true, 'R1', 0])
})

test('the proactive timer, a stream re-dial and a 401 share one refresh; a stale caller refreshes nothing', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  s.refreshGate = deferred()
  const timer = refreshSession()                    // AuthContext's timer
  const stream = refreshSession('A1')               // a stream self-heal that dialled with A1
  await tick()
  s.refreshGate.resolve()
  const [a, b] = await Promise.all([timer, stream])
  assert.equal(a.ok && b.ok, true)
  assert.equal(a.data.expiresIn, 3600, 'the timer still reads expiresIn')
  assert.equal(s.refreshCalls.length, 1)
  const late = await refreshSession('A1')           // a second stream, healing after the rotation
  assert.deepEqual([late.ok, late.stale, late.data], [true, true, null])
  assert.equal(s.refreshCalls.length, 1)
})

test('check 1 — no request URL carries a credential; streams authenticate with a header', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  await http.get('/api/v1/items/1', { page: 2 })
  s.valid = 'gone'
  await http.get('/api/v1/items/2')
  for (const c of s.calls) {
    assert.equal(/[?&#](access_)?token=|[?&]jwt=|[?&]refresh/i.test(c.url), false, 'a credential-looking query parameter was sent')
    assert.equal(c.url.includes('A1') || c.url.includes('R1') || c.url.includes('A2'), false)
  }
  assert.equal(s.refreshCalls[0].url, `${API}/api/v1/auth/refresh`, 'the refresh token rides the body')
  const stream = streamAuth()
  assert.deepEqual(stream, { token: 'A2', headers: { Authorization: 'Bearer A2', 'X-App-Version': '1.0.0', 'X-App-Platform': 'ios' } })   // plus the two update headers (docs/update)
  session.clear()
  assert.deepEqual(streamAuth(), { token: '', headers: undefined })
})

test('the Authorization header goes to our API host only; other hosts get the request without it', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  assert.deepEqual(GUARD, { apiHosts: ['api.example.test'], signedUrlHosts: [], devHosts: [] }, 'a store build has no plain-http hosts')
  await http.get('/api/v1/items/1')
  await http.get(`${API}/api/v1/media/captions/1.vtt`, undefined, { headers: { Accept: 'text/vtt' } })
  await http.get('https://cdn.example.net/captions/1.vtt', undefined, { headers: { Accept: 'text/vtt' } })
  await http.get('https://api.example.test.evil.example.net/x')
  const [own, ownAbsolute, cdn, lookalike] = s.calls
  assert.equal(own.auth, 'Bearer A1')
  assert.equal(ownAbsolute.auth, 'Bearer A1')
  assert.equal(cdn.auth, null, 'a CDN is not handed the session token')
  assert.equal(lookalike.auth, null, 'a look-alike host is not our API')
  assert.match(own.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.notEqual(own.requestId, ownAbsolute.requestId, 'one id per request')
  assert.equal(cdn.requestId, null)
  assert.equal(mayAttachAuth('https://cdn.example.net/promo.mp4'), false)
  assert.equal(mayAttachAuth(`${API}/api/v1/media/promo.mp4`), true)
  /* A 401 from a foreign host has nothing to do with our session. */
  const before = s.refreshCalls.length
  globalThis.fetch = ((inner) => async (url, init) => (String(url).startsWith('https://cdn.') ? new Response('', { status: 401 }) : inner(url, init)))(globalThis.fetch)
  await assert.rejects(http.get('https://cdn.example.net/private.vtt'))
  assert.deepEqual([s.refreshCalls.length, s.expired, session.isAuthed()], [before, 0, true])
})

test('edge 24 — a captive portal page is a connection problem, not data; a plain-text answer still is data', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  const err = await http.get('/api/v1/portal').then(() => null, (e) => e)
  assert.equal(err.code, 'CLIENT_NOT_JSON')
  assert.equal(isNetworkError(err), true)
  assert.equal(await http.get('/api/v1/plain'), 'plain words')
})

test('a failure carries the request id the server echoed, and the log line holds a route template, not the path', async (t) => {
  const lines = []
  t.mock.method(console, 'error', (l) => lines.push(String(l)))
  t.mock.method(console, 'warn', () => {})
  const s = server(); t.after(s.close)
  const secretish = '8fK2mQ9xLp3ZAbCdEfGh'
  globalThis.fetch = ((inner) => async (url, init) => (String(url).includes('/links/') ? new Response('bad gateway', { status: 502, headers: { 'X-Request-Id': 'srv-echo-12345678' } }) : inner(url, init)))(globalThis.fetch)
  const err = await http.get(`/api/v1/links/${secretish}`, { cursor: 'abc' }).then(() => null, (e) => e)
  assert.equal(err.status, 502)
  assert.equal(err.requestId, 'srv-echo-12345678')
  assert.equal(err.traceId, 'srv-echo-12345678', 'a bare 5xx still gets a reference a person can read out')
  assert.match(errorText(err), /\(ref srv-echo\)/)
  assert.equal(lines.length, 1)
  assert.equal(lines[0], '[api] 502 UNKNOWN trace=srv-echo-12345678 GET /api/v1/links/{id}')
  assert.equal(lines.join('\n').includes(secretish), false, 'the share token did not reach the console')
  assert.equal(lines.join('\n').includes('A1'), false)
})

test('docs/update — every request to our API says its version and platform and nothing else; a third party gets neither', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  const seen = []
  const orig = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => { seen.push({ host: new URL(url).host, headers: { ...(init.headers || {}) } }); return orig(url, init) }
  await http.get('/api/v1/items/1')
  const ours = seen.find((c) => c.host === 'api.example.test')
  assert.equal(ours.headers['X-App-Version'], '1.0.0'); assert.equal(ours.headers['X-App-Platform'], 'ios')
  assert.equal(Object.keys(ours.headers).some((k) => /install|device|advert/i.test(k)), false)
  seen.length = 0
  await http.get('https://other.example.test/file.vtt', undefined, { raw: true }).catch(() => {})
  for (const c of seen.filter((x) => x.host !== 'api.example.test')) assert.equal('X-App-Version' in c.headers || 'X-App-Platform' in c.headers, false)
})

test('docs/update — HTTP 426 tells the update host the minimum, and shows the app\'s own words, never the server\'s', async (t) => {
  quiet(t)
  const s = server(); t.after(s.close)
  const { setUpgradeHandler } = await import('@/shared/update/upgradePort.ts')
  const got = []
  setUpgradeHandler((v) => got.push(v)); t.after(() => setUpgradeHandler(null))
  const err = await http.get('/api/v1/old').then(() => null, (e) => e)
  assert.equal(err.status, 426); assert.equal(err.code, 'UPGRADE_REQUIRED')
  assert.equal(err.message, 'This version of Nibras needs an update.')
  assert.doesNotMatch(errorText(err), /Server words/)
  assert.deepEqual(got, ['1.5.0'])
  assert.equal(s.refreshCalls.length, 0, 'a 426 is not an expired session')
  assert.equal(s.expired, 0)
})
