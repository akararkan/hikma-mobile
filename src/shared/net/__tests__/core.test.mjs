/* The networking and security core (src/shared/net/core).
   Section numbers are the networking brief's; "edge N" is its edge-case table (§10).
   Every token, key and address in this file is MADE UP and assembled at run time. Nothing here is a real
   credential, and nothing here talks to a network.
   Run: npm run test:security */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REDACTED, isSensitiveKey, scrubString, redact, routeTemplate,
  assertSchemaSafe, sanitizeEvent, scrubProps, scrubBreadcrumb, scrubEvent,
  UnsafeUrlError, assertSafeRequestUrl, unsafeReason, shouldAttachAuth, mayCarryAuth, assertRedirectTargetSafe, guardOptionsFor,
  backoffDelayMs, parseRetryAfter, isRetryable, runWithRetry,
  CircuitBreaker, countsAsBackendFailure,
  kindFromStatus, kindOf, isRetryableKind, supportCode, uuidV4, isRequestId, CLIENT_CODES,
  createRefresher, classifyRefreshResponse,
  keysToWipe, ownerDecision, runCleanup, clearSecretsOnFreshInstall, INSTALL_MARKER,
} from '../core/index.ts'

/* ---- made-up secrets ---- */
const FAKE_JWT = ['eyJ' + 'hbGciOiJub25lIn0', 'eyJ' + 'zdWIiOiJmYWtlIn0', 'c2lnbmF0dXJl'].join('.')
const FAKE_BEARER = 'Bearer ' + 'abcDEF123456.' + 'ghiJKL789012'
const FAKE_KEY_ID = 'AKIA' + 'FAKEFAKEFAKE1234'
const FAKE_PEM = '-----BEGIN ' + 'PRIVATE KEY-----\nMIIfake\n-----END ' + 'PRIVATE KEY-----'
const SIG = 'X-Amz-Signature'
const PRESIGNED = `https://storage.example.org/bucket/obj.jpg?X-Amz-Algorithm=AWS4&${SIG}=${'a1b2c3'.repeat(8)}&X-Amz-Expires=600`
const GUARD = { apiHosts: ['api.example.org'], signedUrlHosts: ['storage.example.org'], devHosts: [] }
const DEV_GUARD = { ...GUARD, devHosts: ['localhost', '10.0.2.2'] }
const reasonOf = (url, o = GUARD) => { try { assertSafeRequestUrl(url, o); return null } catch (e) { assert.ok(e instanceof UnsafeUrlError); return e.reason } }

/* ============ §3.10 redaction ============ */

test('sensitive key names: substrings and exact short words', () => {
  for (const k of ['Authorization', 'access_token', 'refreshToken', 'X-Api-Key', 'password', 'Set-Cookie', 'client_secret', 'sessionId', 'jwt', 'X-Amz-Signature', 'otp', 'pin', 'code', 'sig', 'csrf']) {
    assert.equal(isSensitiveKey(k), true, k)
  }
  for (const k of ['shipping', 'mapping', 'page', 'postId', 'keyboard', 'decode', 'author', 'spinner', 'status', 'route']) {
    assert.equal(isSensitiveKey(k), false, k)
  }
})

test('scrubString removes JWTs, auth headers, key ids, key blocks, URL credentials and sensitive query values', () => {
  const dirty = [
    `jwt=${FAKE_JWT}`, `header ${FAKE_BEARER}`, `Basic ${'dXNlcjpwYXNzd29yZA=='}`, FAKE_KEY_ID, FAKE_PEM,
    'https://someone:hunter2hunter2@db.example.org/x', PRESIGNED,
    'wss://api.example.org/stream?token=abcdef123456&page=2#access_token=zzz999',
  ].join(' | ')
  const clean = scrubString(dirty)
  for (const secret of [FAKE_JWT, 'abcDEF123456', 'dXNlcjpwYXNzd29yZA', FAKE_KEY_ID, 'MIIfake', 'hunter2hunter2', 'a1b2c3a1b2c3', 'abcdef123456', 'zzz999']) {
    assert.equal(clean.includes(secret), false, `leaked: ${secret.slice(0, 6)}…`)
  }
  assert.ok(clean.includes('page=2'), 'harmless parameters stay')
  assert.ok(clean.includes('X-Amz-Expires=600'))
  assert.ok(clean.includes(REDACTED))
})

test('redact: by key name, by value shape, bounded, cycle-safe, no binary, no functions', () => {
  const cyc = { name: 'loop' }
  cyc.self = cyc
  const out = redact({
    authorization: FAKE_BEARER, nested: { refresh_token: 'r-1', note: `saw ${FAKE_JWT}` },
    list: [{ password: 'p' }, 'plain'], bytes: new Uint8Array(4), fn: () => 1, big: 10n, when: new Date(0),
    err: new Error(`failed with ${FAKE_BEARER}`), cyc, long: 'x'.repeat(5000),
  })
  const text = JSON.stringify(out)
  assert.equal(out.authorization, REDACTED)
  assert.equal(out.nested.refresh_token, REDACTED)
  assert.equal(out.list[0].password, REDACTED)
  assert.equal(out.bytes, '[binary]')
  assert.equal(out.fn, undefined)
  assert.equal(out.big, '10')
  assert.equal(out.when, '1970-01-01T00:00:00.000Z')
  assert.equal(out.cyc.self, '[circular]')
  assert.ok(out.long.length < 2100 && out.long.includes('[truncated 3000]'))
  assert.equal(text.includes(FAKE_JWT), false)
  assert.equal(text.includes('abcDEF123456'), false)

  let deep = { v: 1 }
  for (let i = 0; i < 20; i += 1) deep = { d: deep }
  assert.ok(JSON.stringify(redact(deep)).includes('[max depth]'))
  const wide = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, i]))
  assert.equal(Object.keys(redact(wide)).length, 100)
})

test('edge 51: a password inside an exception message is scrubbed', () => {
  const e = new Error('login failed for https://u:SuperSecret9@api.example.org/x?password=SuperSecret9')
  const out = redact(e)
  assert.equal(JSON.stringify(out).includes('SuperSecret9'), false)
})

test('routeTemplate: ids, share tokens and queries never reach a log line', () => {
  const uuid = '9f1c2d3e-4a5b-4c6d-8e7f-0123456789ab'
  assert.equal(routeTemplate(`/api/v1/posts/${uuid}`), '/api/v1/posts/{id}')
  assert.equal(routeTemplate(`/api/v1/posts/${uuid}/comments?cursor=abc&size=20`), '/api/v1/posts/{id}/comments')
  assert.equal(routeTemplate('/api/v1/messages/355456387759665152/info'), '/api/v1/messages/{id}/info')
  assert.equal(routeTemplate('/api/v1/links/8fK2mQ9xLp3Z'), '/api/v1/links/{id}')
  assert.equal(routeTemplate('/api/v1/group-invites/AbCdEfGhIjKlMnOpQrSt/accept'), '/api/v1/group-invites/{id}/accept')
  assert.equal(routeTemplate('/api/v1/users/some.person'), '/api/v1/users/{id}')
  assert.equal(routeTemplate('/api/v1/users/me'), '/api/v1/users/me')
  assert.equal(routeTemplate('/api/v1/notifications/stream'), '/api/v1/notifications/stream')
  assert.equal(routeTemplate('/api/v1/auth/refresh'), '/api/v1/auth/refresh')
  assert.equal(routeTemplate(`https://api.example.org/api/v1/posts/${uuid}?x=1`), '/api/v1/posts/{id}')
  assert.equal(routeTemplate('/api/v1/posts/undefined'), '/api/v1/posts/undefined', 'the unhydrated-parameter bug stays visible')
  assert.equal(routeTemplate('/api/v1/tags/%D9%83%D8%AA%D8%A7%D8%A8'), '/api/v1/tags/{id}')
})

/* ============ §6.6 / §7.3 analytics ============ */

const SCHEMA = {
  create_flow_started: { kind: 'string' },
  publish_job_created: { kind: 'string', items: 'number' },
  publish_job_failed: { reason: 'string', retried: 'boolean' },
}

test('§7.3: the analytics schema is safe, and a schema with a secret-looking property is refused', () => {
  assert.doesNotThrow(() => assertSchemaSafe(SCHEMA))
  assert.throws(() => assertSchemaSafe({ login: { token: 'string' } }), /sensitive property "token"/)
  assert.throws(() => assertSchemaSafe({ login: { user_password: 'string' } }))
  assert.throws(() => assertSchemaSafe({ login: { sessionId: 'string' } }))
  /* "code" is on the list because one-time codes are called that. An event that reports a FAILURE code
     has to name the property something else (the app's publish_job_failed event does today: see the report). */
  assert.throws(() => assertSchemaSafe({ publish_job_failed: { code: 'string' } }), /sensitive property "code"/)
})

test('analytics allow-list: unknown events and undeclared or mistyped properties are dropped', () => {
  assert.equal(sanitizeEvent('made_up_event', { a: 1 }, SCHEMA), null)
  assert.equal(sanitizeEvent('constructor', {}, SCHEMA), null, 'prototype keys are not events')
  const e = sanitizeEvent('publish_job_created', { kind: 'POST', items: 3, caption: 'private text', extra: true }, SCHEMA)
  assert.deepEqual(e, { name: 'publish_job_created', props: { kind: 'POST', items: 3 } })
  assert.deepEqual(sanitizeEvent('publish_job_created', { kind: 7, items: 'three' }, SCHEMA).props, {})
  assert.deepEqual(sanitizeEvent('publish_job_created', { kind: 'P', items: Number.NaN }, SCHEMA).props, { kind: 'P' })
  assert.equal(sanitizeEvent('create_flow_started', { kind: 'k'.repeat(300) }, SCHEMA).props.kind.length, 100)
  assert.deepEqual(sanitizeEvent('create_flow_started', null, SCHEMA).props, {})
})

test('§7.3 fuzz + edge 52: token-like, JWT-like, email-like, phone-like and URL-with-token values never leave', () => {
  const hostile = [
    FAKE_JWT, FAKE_BEARER, FAKE_KEY_ID, FAKE_PEM, PRESIGNED,
    'someone@example.org', 'reach me at a.b@mail.example.org please', '+964 750 123 4567', '00447700900123',
    'https://api.example.org/x?token=abcdef123456', 'https://u:pw123456@host.example.org/',
  ]
  for (const [event, props] of Object.entries(SCHEMA)) {
    for (const prop of Object.keys(props)) {
      for (const value of hostile) {
        const out = sanitizeEvent(event, { [prop]: value }, SCHEMA)
        assert.equal(JSON.stringify(out).includes(value), false, `${event}.${prop} leaked a hostile value`)
        assert.equal(prop in out.props, false, `${event}.${prop} must be dropped, not masked`)
      }
    }
  }
})

test('scrubProps — the floor under today’s un-schema’d events: hostile values dropped, small primitives kept', () => {
  /* The nine create-flow events as the app sends them today (features/create/services/analytics.ts). */
  assert.deepEqual(scrubProps({ kind: 'REEL', step: 'caption' }), { kind: 'REEL', step: 'caption' })
  assert.deepEqual(scrubProps({ state: 'UPLOADING', durationMs: 5321 }), { state: 'UPLOADING', durationMs: 5321 })
  assert.deepEqual(scrubProps({ code: 'VIDEO_TOO_LARGE' }), { code: 'VIDEO_TOO_LARGE' }, 'an error code is not a secret by value')
  /* …and what must never ride along, whatever the property is called. */
  for (const hostile of [FAKE_JWT, FAKE_BEARER, PRESIGNED, FAKE_KEY_ID, 'someone@example.org', '+964 750 123 4567', 'https://api.example.org/x?token=abcdef123456']) {
    assert.deepEqual(scrubProps({ code: hostile, kind: 'POST' }), { kind: 'POST' }, 'dropped, not masked')
  }
  assert.deepEqual(scrubProps({ a: null, b: undefined, c: { nested: 1 }, d: [1], e: Number.NaN, f: () => 1, g: true }), { g: true })
  assert.equal(scrubProps({ reason: 'x'.repeat(500) }).reason.length, 100)
  assert.deepEqual(scrubProps(null), {})
  assert.equal(Object.keys(scrubProps(Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`p${i}`, i])))).length, 20)
})

/* ============ §6.5 / §7.3 crash reports ============ */

test('§7.3 crash hook: a fake token in message, URL, extra, breadcrumb and headers never reaches the event', () => {
  const event = {
    message: `request failed with ${FAKE_BEARER}`,
    request: {
      url: `https://api.example.org/api/v1/stream?token=${FAKE_JWT}`,
      headers: { Authorization: FAKE_BEARER, Cookie: `IRC_TOKEN=${FAKE_JWT}`, Accept: 'application/json' },
      cookies: { IRC_TOKEN: FAKE_JWT },
      data: { password: 'hunter2hunter2', text: 'a private message' },
      query_string: { token: FAKE_JWT, page: '2' },
    },
    user: { id: 'u_opaque_1', email: 'someone@example.org', username: 'someone', ip_address: '203.0.113.9' },
    extra: { upload: PRESIGNED, note: FAKE_PEM, nested: { api_key: FAKE_KEY_ID } },
    contexts: { session: { refreshToken: 'r-abc-123' } },
    breadcrumbs: [
      { category: 'http', message: `GET /x?access_token=${FAKE_JWT}`, data: { url: PRESIGNED, method: 'GET', status: 200, request_body: { text: 'a private message' }, responseBody: 'secret reply', authorization: FAKE_BEARER } },
    ],
    exception: { values: [{ type: 'Error', value: `boom ${FAKE_JWT}` }] },
  }
  const out = scrubEvent(event)
  const text = JSON.stringify(out)
  for (const secret of [FAKE_JWT, 'abcDEF123456', 'hunter2hunter2', 'a private message', 'secret reply', 'someone@example.org', '203.0.113.9', 'a1b2c3a1b2c3', 'MIIfake', FAKE_KEY_ID, 'r-abc-123']) {
    assert.equal(text.includes(secret), false, `leaked: ${secret.slice(0, 8)}…`)
  }
  assert.deepEqual(out.user, { id: 'u_opaque_1' })
  assert.equal('cookies' in out.request, false)
  assert.equal('data' in out.request, false)
  assert.equal(out.request.headers.Accept, 'application/json')
  assert.equal(out.request.query_string.page, '2')
  assert.equal(out.breadcrumbs[0].data.method, 'GET')
  assert.equal(out.breadcrumbs[0].data.status, 200)
  assert.equal('request_body' in out.breadcrumbs[0].data, false)
  assert.equal('responseBody' in out.breadcrumbs[0].data, false)
  /* The original object is not mutated. */
  assert.ok(event.request.headers.Authorization.includes('abcDEF123456'))
  assert.equal(scrubEvent({ user: { email: 'x@example.org' } }).user, undefined)
  assert.deepEqual(scrubBreadcrumb({ message: 'plain' }), { message: 'plain' })
})

/* ============ §3.11 / §7.2 URL guard ============ */

test('§7.2: a credential-like name in the query is refused, for every name on the list', () => {
  for (const name of ['access_token', 'token', 'api_key', 'jwt', 'session', 'otp', 'password', 'refresh_token', 'sig', 'code']) {
    assert.equal(reasonOf(`https://api.example.org/api/v1/x?${name}=abc123`), 'credential_in_query', name)
  }
  assert.equal(reasonOf('https://api.example.org/api/v1/x?page=2&size=20&q=hello'), null)
})

test('§7.2: the same names in the fragment are refused', () => {
  assert.equal(reasonOf('https://api.example.org/cb#access_token=abc123'), 'credential_in_fragment')
  assert.equal(reasonOf('https://api.example.org/cb#section-2'), null)
})

test('§7.2: a stream or WebSocket URL with ?token= is refused', () => {
  assert.equal(reasonOf('wss://api.example.org/ws?token=abc123'), 'credential_in_query')
  assert.equal(reasonOf('https://api.example.org/api/v1/notifications/stream?token=abc123'), 'credential_in_query')
  assert.equal(reasonOf('wss://api.example.org/ws'), null)
})

test('§7.2: a presigned URL on a storage host is allowed, gets no Authorization, and logs without its signature', () => {
  const u = assertSafeRequestUrl(PRESIGNED, GUARD)
  assert.equal(shouldAttachAuth(u, GUARD), false)
  assert.equal(mayCarryAuth(PRESIGNED, GUARD), false)
  assert.equal(scrubString(PRESIGNED).includes('a1b2c3'), false)
  /* The same signature on a host that is NOT a storage host is refused. */
  assert.equal(reasonOf(PRESIGNED.replace('storage.example.org', 'api.example.org')), 'credential_in_query')
})

test('§7.2 + edge 26: a redirect to another host, or down to http, is refused', () => {
  assert.throws(() => assertRedirectTargetSafe('https://evil.example.net/x', GUARD), (e) => e instanceof UnsafeUrlError && e.reason === 'host_not_allowed')
  assert.throws(() => assertRedirectTargetSafe('http://api.example.org/x', GUARD), (e) => e.reason === 'scheme')
  assert.doesNotThrow(() => assertRedirectTargetSafe('https://api.example.org/y', GUARD))
})

test('TLS only: plain http and ws are refused in a store build, and allowed only for NAMED dev hosts', () => {
  assert.equal(reasonOf('http://api.example.org/x'), 'scheme')
  assert.equal(reasonOf('ws://api.example.org/ws'), 'scheme')
  assert.equal(reasonOf('ftp://api.example.org/x'), 'scheme')
  assert.equal(reasonOf('http://localhost:8080/api/v1/x'), 'scheme', 'no dev hosts in a store build')
  assert.equal(reasonOf('http://localhost:8080/api/v1/x', DEV_GUARD), null)
  assert.equal(reasonOf('http://10.0.2.2:8080/api/v1/x', DEV_GUARD), null)
  assert.equal(reasonOf('http://api.example.org/x', DEV_GUARD), 'scheme', 'a dev build still refuses http to a real host')
})

test('user info, unknown hosts, look-alike hosts and garbage are refused; the error never carries the URL', () => {
  assert.equal(reasonOf('https://user:pw@api.example.org/x'), 'userinfo')
  assert.equal(reasonOf('https://cdn.other.example.net/x'), 'host_not_allowed')
  assert.equal(reasonOf('https://api.example.org.evil.example.net/x'), 'host_not_allowed')
  assert.equal(reasonOf('https://API.EXAMPLE.ORG/x'), null, 'hosts compare case-insensitively')
  assert.equal(reasonOf('not a url'), 'parse')
  assert.equal(reasonOf(''), 'parse')
  assert.equal(unsafeReason('https://api.example.org/x?token=abc123', GUARD), 'credential_in_query')
  assert.equal(unsafeReason('https://api.example.org/x', GUARD), null)
  try { assertSafeRequestUrl('https://api.example.org/x?token=SECRETVALUE123', GUARD); assert.fail('must throw') } catch (e) {
    assert.equal(String(e.message).includes('SECRETVALUE123'), false)
    assert.equal(String(e.stack).includes('SECRETVALUE123'), false)
    assert.equal(e.message, 'unsafe_url credential_in_query')
  }
})

test('the Authorization header goes only to our own API hosts', () => {
  assert.equal(mayCarryAuth('https://api.example.org/api/v1/media/x.mp4', GUARD), true)
  assert.equal(mayCarryAuth('https://storage.example.org/x.mp4', GUARD), false)
  assert.equal(mayCarryAuth('https://cdn.other.example.net/x.vtt', GUARD), false)
  assert.equal(mayCarryAuth('https://api.example.org.evil.example.net/x', GUARD), false)
  assert.equal(mayCarryAuth('https://user:pw@api.example.org/x', GUARD), false)
  assert.equal(mayCarryAuth('/relative/path', GUARD), false, 'a relative path is not a decision this function makes')
  assert.equal(mayCarryAuth('http://localhost:8080/x', DEV_GUARD), true)
})

test('guardOptionsFor: host lists come from the configured base; dev hosts exist only in a dev build', () => {
  const store = guardOptionsFor({ apiBase: 'https://api.example.org', allowDevHosts: false, signedUrlHosts: ['Storage.Example.org', ''] })
  assert.deepEqual(store, { apiHosts: ['api.example.org'], signedUrlHosts: ['storage.example.org'], devHosts: [] })

  /* A store build that was handed an http base refuses to send: that is the intended failure. */
  const bad = guardOptionsFor({ apiBase: 'http://localhost:8080', allowDevHosts: false })
  assert.deepEqual(bad.devHosts, [])
  assert.equal(reasonOf('http://localhost:8080/api/v1/x', bad), 'scheme')

  const dev = guardOptionsFor({ apiBase: 'http://dev-box.local:8080', allowDevHosts: true })
  assert.ok(dev.devHosts.includes('localhost') && dev.devHosts.includes('10.0.2.2') && dev.devHosts.includes('dev-box.local'))
  assert.equal(reasonOf('http://dev-box.local:8080/api/v1/x', dev), null)

  const httpsDev = guardOptionsFor({ apiBase: 'https://staging.example.org', allowDevHosts: true })
  assert.equal(httpsDev.devHosts.includes('staging.example.org'), false, 'an https base is never demoted to a dev host')
  assert.deepEqual(guardOptionsFor({ apiBase: '', allowDevHosts: false }).apiHosts, [])
})

/* ============ §3.7 retries ============ */

test('backoff: full jitter between 0 and min(cap, base·2^attempt)', () => {
  const p = { baseMs: 500, capMs: 8000 }
  assert.equal(backoffDelayMs(0, p, () => 0), 0)
  assert.equal(backoffDelayMs(0, p, () => 0.999), 499)
  assert.equal(backoffDelayMs(3, p, () => 0.5), 2000)
  assert.equal(backoffDelayMs(10, p, () => 0.999), 7992, 'capped')
  assert.equal(backoffDelayMs(-4, p, () => 0.999), 499, 'a negative attempt is attempt 0')
  for (let i = 0; i < 200; i += 1) { const d = backoffDelayMs(2, p); assert.ok(d >= 0 && d < 2000) }
})

test('Retry-After: seconds, a date, a date in the past (edge 22), nonsense, and the 5-minute cap', () => {
  const now = Date.parse('2026-12-23T10:00:00Z')
  assert.equal(parseRetryAfter('30', now), 30_000)
  assert.equal(parseRetryAfter(' 7 ', now), 7000)
  assert.equal(parseRetryAfter('Wed, 23 Dec 2026 10:00:20 GMT', now), 20_000)
  assert.equal(parseRetryAfter('Wed, 23 Dec 2026 09:00:00 GMT', now), 0)
  assert.equal(parseRetryAfter('99999', now), 300_000)
  assert.equal(parseRetryAfter('soon', now), undefined)
  assert.equal(parseRetryAfter('', now), undefined)
  assert.equal(parseRetryAfter(null, now), undefined)
  assert.equal(parseRetryAfter(undefined, now), undefined)
})

test('what may be retried: safe methods, or POST/PATCH only with an idempotency key; never an abort', () => {
  const r = (method, kind, status, key = false) => isRetryable({ method, kind, status, hasIdempotencyKey: key })
  assert.equal(r('GET', 'network'), true)
  assert.equal(r('get', 'timeout'), true)
  for (const s of [408, 429, 502, 503, 504]) assert.equal(r('GET', 'status', s), true, String(s))
  for (const s of [400, 401, 403, 404, 409, 422, 426, 500]) assert.equal(r('GET', 'status', s), false, String(s))
  assert.equal(r('POST', 'network'), false)
  assert.equal(r('PATCH', 'status', 503), false)
  assert.equal(r('POST', 'network', undefined, true), true)
  assert.equal(r('PATCH', 'status', 503, true), true)
  assert.equal(r('PUT', 'timeout'), true)
  assert.equal(r('DELETE', 'status', 502), true)
  assert.equal(r('GET', 'aborted'), false)
  assert.equal(r('POST', 'aborted', undefined, true), false)
})

const fakeClock = () => { let t = 0; const sleeps = []; return { now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms }, sleeps, advance: (ms) => { t += ms } } }

test('edge 23: the request count equals the policy, not a multiple of it', async () => {
  const c = fakeClock(); let calls = 0
  const err = { retryable: true }
  await assert.rejects(runWithRetry(async () => { calls += 1; throw err }, { maxAttempts: 3, baseMs: 500, capMs: 8000, budgetMs: 20_000 }, { ...c, rng: () => 0.5 }, (e) => e))
  assert.equal(calls, 3)
  assert.deepEqual(c.sleeps, [250, 500])

  calls = 0
  const ok = await runWithRetry(async (attempt) => { calls += 1; if (attempt < 1) throw err; return 'done' }, { maxAttempts: 3, baseMs: 500, capMs: 8000, budgetMs: 20_000 }, { ...fakeClock(), rng: () => 0 }, (e) => e)
  assert.deepEqual([ok, calls], ['done', 2])

  calls = 0
  await assert.rejects(runWithRetry(async () => { calls += 1; throw { retryable: false } }, { maxAttempts: 3, baseMs: 500, capMs: 8000, budgetMs: 20_000 }, { ...fakeClock(), rng: () => 0.5 }, (e) => e))
  assert.equal(calls, 1, 'a failure that can not be helped is not repeated')
})

test('edge 20: a Retry-After longer than the time budget stops the retry; a short one is honoured instead of backoff', async () => {
  const c = fakeClock(); let calls = 0
  await assert.rejects(runWithRetry(async () => { calls += 1; throw { retryable: true, retryAfterMs: 60_000 } }, { maxAttempts: 3, baseMs: 500, capMs: 8000, budgetMs: 20_000 }, { ...c, rng: () => 0.5 }, (e) => e))
  assert.deepEqual([calls, c.sleeps], [1, []])

  const c2 = fakeClock(); calls = 0
  await assert.rejects(runWithRetry(async () => { calls += 1; throw { retryable: true, retryAfterMs: 3000 } }, { maxAttempts: 3, baseMs: 500, capMs: 8000, budgetMs: 20_000 }, { ...c2, rng: () => 0.5 }, (e) => e))
  assert.deepEqual([calls, c2.sleeps], [3, [3000, 3000]])
})

test('a caller abort stops the retry loop before the next attempt', async () => {
  const ctl = new AbortController(); let calls = 0
  const c = fakeClock()
  await assert.rejects(runWithRetry(async () => { calls += 1; ctl.abort(); throw { retryable: true } }, { maxAttempts: 5, baseMs: 500, capMs: 8000, budgetMs: 20_000 }, { ...c, rng: () => 0.5, signal: ctl.signal }, (e) => e))
  assert.equal(calls, 1)
})

/* ============ §6.3 circuit breaker ============ */

test('edge 49 + 50: opens after 5 failures, fails fast, allows ONE probe after the wait, closes on success', () => {
  let t = 0
  const b = new CircuitBreaker({ failureThreshold: 5, openMs: 20_000, now: () => t })
  for (let i = 0; i < 4; i += 1) { assert.equal(b.canRequest(), true); b.onFailure() }
  assert.equal(b.getState(), 'closed')
  b.onFailure()
  assert.equal(b.getState(), 'open')
  assert.equal(b.canRequest(), false)
  assert.equal(b.msUntilProbe(), 20_000)
  t = 19_999
  assert.equal(b.canRequest(), false)
  assert.equal(b.msUntilProbe(), 1)
  t = 20_000
  assert.equal(b.getState(), 'half_open')
  assert.equal(b.canRequest(), true, 'the probe')
  assert.equal(b.canRequest(), false, 'only one probe at a time')
  b.onSuccess()
  assert.equal(b.getState(), 'closed')
  assert.equal(b.canRequest(), true)
  assert.equal(b.msUntilProbe(), 0)
})

test('a failed probe reopens the circuit for a full wait; a success in between resets the count', () => {
  let t = 0
  const b = new CircuitBreaker({ failureThreshold: 3, openMs: 1000, now: () => t })
  b.onFailure(); b.onFailure(); b.onSuccess(); b.onFailure(); b.onFailure()
  assert.equal(b.getState(), 'closed', 'failures must be consecutive')
  b.onFailure()
  assert.equal(b.getState(), 'open')
  t = 1000
  assert.equal(b.canRequest(), true)
  b.onFailure()
  assert.equal(b.getState(), 'open')
  assert.equal(b.msUntilProbe(), 1000)
})

test('acceptance 20 + edge 48: offline never counts, 429 never counts, 4xx never counts', () => {
  assert.equal(countsAsBackendFailure('network'), true)
  assert.equal(countsAsBackendFailure('timeout'), true)
  for (const s of [500, 502, 503, 504]) assert.equal(countsAsBackendFailure('status', s), true)
  for (const s of [400, 401, 403, 404, 409, 422, 426, 429]) assert.equal(countsAsBackendFailure('status', s), false, String(s))
  assert.equal(countsAsBackendFailure('network', undefined, false), false, 'the device is offline')
  assert.equal(countsAsBackendFailure('status', 503, false), false)
})

/* ============ §3.5 error kinds, §3.4 request ids ============ */

test('every status maps to one kind; client-side failures map by code', () => {
  const table = { 400: 'validation', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 408: 'timeout', 409: 'conflict', 410: 'not_found', 422: 'validation', 426: 'unsupported_version', 429: 'rate_limited', 500: 'server', 502: 'server', 503: 'server', 504: 'server', 418: 'unknown', 302: 'unknown' }
  for (const [s, k] of Object.entries(table)) assert.equal(kindFromStatus(Number(s)), k, s)
  assert.equal(kindOf({ name: 'AbortError' }), 'aborted')
  assert.equal(kindOf({ status: 0, code: CLIENT_CODES.timeout }), 'timeout')
  assert.equal(kindOf({ status: 0, code: CLIENT_CODES.network }), 'network')
  assert.equal(kindOf({ code: CLIENT_CODES.refreshUnreachable }), 'network')
  assert.equal(kindOf({ status: 0, code: CLIENT_CODES.circuitOpen }), 'circuit_open')
  assert.equal(kindOf({ status: 0, code: CLIENT_CODES.unsafeUrl }), 'unknown')
  assert.equal(kindOf(new TypeError('Network request failed')), 'network', 'no status at all: fetch itself failed')
  assert.equal(kindOf({ status: 404, code: 'POST_NOT_FOUND' }), 'not_found')
  assert.equal(kindOf(null), 'unknown')
  assert.equal(isRetryableKind('network'), true)
  assert.equal(isRetryableKind('server', 503), true)
  assert.equal(isRetryableKind('server', 500), false)
  assert.equal(isRetryableKind('aborted'), false)
  assert.equal(isRetryableKind('unsupported_version'), false, 'edge 31: a 426 is never retried')
})

test('request ids are version-4 UUIDs from the supplied random source; the support code is the last 8 characters', () => {
  let n = 0
  const id = uuidV4((len) => Uint8Array.from({ length: len }, () => (n += 37) % 256))
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(isRequestId(id), true)
  assert.equal(supportCode(id), id.slice(-8))
  assert.equal(supportCode('short'), null)
  assert.equal(supportCode(null), null)
  assert.equal(isRequestId('has spaces in it'), false)
  assert.equal(isRequestId('x'.repeat(65)), false)
  assert.throws(() => uuidV4(() => new Uint8Array(4)))
  const seen = new Set(Array.from({ length: 500 }, () => uuidV4((len) => crypto.getRandomValues(new Uint8Array(len)))))
  assert.equal(seen.size, 500)
})

/* ============ §4.4 / §7.5 single-flight refresh ============ */

/** A fake session + refresh endpoint. `respond` decides each refresh call's outcome. */
function world({ access = 'A1', refreshTok = 'R1', respond } = {}) {
  const w = {
    access, refreshTok, calls: 0, adopted: [], pending: [],
    /** Resolve the oldest pending refresh call. */
    settle(outcome) { w.pending.shift()(outcome) },
  }
  w.refresher = createRefresher({
    getAccessToken: () => w.access,
    callRefresh: () => {
      w.calls += 1
      if (respond) return respond(w)
      return new Promise((resolve) => { w.pending.push(resolve) })
    },
    adopt: (t) => { w.adopted.push(t); w.access = t.accessToken; if (t.refreshToken) w.refreshTok = t.refreshToken },
  })
  return w
}
const rotated = (n) => ({ ok: true, tokens: { accessToken: `A${n}`, refreshToken: `R${n}` }, data: { expiresIn: 3600 } })
const tick = () => new Promise((r) => setImmediate(r))

test('§7.5 / edge 1: 30 parallel 401s cause exactly one refresh, and all 30 replay with the new token', async () => {
  const w = world()
  const waiting = Array.from({ length: 30 }, () => w.refresher.refresh('A1'))
  assert.equal(w.calls, 1)
  assert.equal(w.refresher.isRefreshing(), true)
  w.settle(rotated(2))
  const results = await Promise.all(waiting)
  assert.equal(w.calls, 1)
  assert.equal(results.every((r) => r.ok === true), true)
  assert.deepEqual([w.access, w.refreshTok, w.adopted.length], ['A2', 'R2', 1])
  assert.equal(w.refresher.isRefreshing(), false)
})

test('§7.5 / edge 2: a late 401 from a request signed with the OLD token does not start a second refresh', async () => {
  const w = world()
  const first = w.refresher.refresh('A1')
  w.settle(rotated(2))
  await first
  const late = await w.refresher.refresh('A1')
  assert.deepEqual(late, { ok: true, data: null, stale: true })
  assert.equal(w.calls, 1, 'no second rotation')
  /* A 401 for the CURRENT token is a real expiry: that one does refresh. */
  const real = w.refresher.refresh('A2')
  assert.equal(w.calls, 2)
  w.settle(rotated(3))
  assert.equal((await real).ok, true)
})

test('§7.5 / edge 6: a rejected refresh reaches all 10 waiters as ONE rejection, with the server code', async () => {
  const w = world()
  const waiting = Array.from({ length: 10 }, () => w.refresher.refresh('A1'))
  w.settle({ ok: false, reason: 'rejected', code: 'AUTH_REFRESH_TOKEN_REUSED' })
  const results = await Promise.all(waiting)
  assert.equal(w.calls, 1)
  assert.equal(new Set(results).size, 1, 'the very same result object: the caller signs out once')
  assert.deepEqual(results[0], { ok: false, reason: 'rejected', code: 'AUTH_REFRESH_TOKEN_REUSED' })
  assert.deepEqual(w.adopted, [])
})

test('§7.5 / edge 5 + 12: an unreachable refresh keeps the tokens and is not a sign-out', async () => {
  const w = world()
  const p = w.refresher.refresh('A1')
  w.settle({ ok: false, reason: 'unreachable', code: null })
  assert.deepEqual(await p, { ok: false, reason: 'unreachable', code: null })
  assert.deepEqual([w.access, w.refreshTok], ['A1', 'R1'])
  /* The transport threw instead of answering: same outcome. */
  const thrower = world({ respond: () => Promise.reject(new TypeError('Network request failed')) })
  assert.deepEqual(await thrower.refresher.refresh('A1'), { ok: false, reason: 'unreachable', code: null })
  assert.deepEqual([thrower.access, thrower.adopted.length], ['A1', 0])
  /* And the next attempt, when the network is back, works. */
  const again = w.refresher.refresh('A1')
  w.settle(rotated(2))
  assert.equal((await again).ok, true)
  assert.equal(w.access, 'A2')
})

test('§7.5 / edge 4: logout while a refresh is in flight — the new token is NOT written afterwards', async () => {
  const w = world()
  const p = w.refresher.refresh('A1')
  /* logout: the app invalidates, then clears the session */
  w.refresher.invalidate()
  w.access = ''; w.refreshTok = ''
  w.settle(rotated(2))
  assert.deepEqual(await p, { ok: false, reason: 'superseded', code: null })
  assert.deepEqual([w.access, w.refreshTok, w.adopted.length], ['', '', 0], 'the session stays dead')
})

test('edge 40: an account switch during a refresh discards it, and the new account gets its own refresh', async () => {
  const w = world()
  const old = w.refresher.refresh('A1')
  w.refresher.invalidate()
  w.access = 'B1'; w.refreshTok = 'RB1'            // account B signed in
  const mine = w.refresher.refresh('B1')
  assert.equal(w.calls, 2, 'B does not join A’s discarded refresh')
  w.settle(rotated(2))                             // A's late answer
  assert.equal((await old).ok, false)
  assert.equal(w.access, 'B1', 'A’s tokens were not written over B’s')
  w.settle({ ok: true, tokens: { accessToken: 'B2', refreshToken: 'RB2' } })
  assert.equal((await mine).ok, true)
  assert.deepEqual([w.access, w.refreshTok], ['B2', 'RB2'])
})

test('a password change during a refresh: the newer pair wins, and the old token’s refusal signs nobody out', async () => {
  const w = world()
  const p = w.refresher.refresh('A1')
  w.access = 'P1'; w.refreshTok = 'RP1'            // change-password answered first and handed back a fresh pair
  w.settle({ ok: false, reason: 'rejected', code: 'AUTH_REFRESH_TOKEN_NOT_FOUND' })   // the old one was revoked by it
  assert.deepEqual(await p, { ok: true, data: null, stale: true })
  assert.deepEqual([w.access, w.refreshTok, w.adopted.length], ['P1', 'RP1', 0])

  const w2 = world()
  const p2 = w2.refresher.refresh('A1')
  w2.access = 'P1'; w2.refreshTok = 'RP1'
  w2.settle(rotated(2))                             // or the refresh won the race server-side: still not adopted over the newer pair
  assert.equal((await p2).stale, true)
  assert.deepEqual([w2.access, w2.refreshTok], ['P1', 'RP1'])
})

test('§7.5: a proactive refresh is shared with the 401 path, and a second proactive call reuses it', async () => {
  const w = world()
  const timer = w.refresher.refresh()               // no used token: the proactive timer
  const reactive = w.refresher.refresh('A1')
  const timerAgain = w.refresher.refresh()
  assert.equal(w.calls, 1)
  w.settle(rotated(2))
  const [a, b, c] = await Promise.all([timer, reactive, timerAgain])
  assert.equal(a.ok && b.ok && c.ok, true)
  assert.deepEqual(a.data, { expiresIn: 3600 }, 'the timer reads expiresIn from the same result')
  assert.equal(w.adopted.length, 1)
})

test('§7.5 / edge 1: a wrapper that replays once never loops on a second 401', async () => {
  const w = world({ respond: async (x) => rotated(x.calls + 1) })
  let sends = 0
  /* The shape of http.js: send → 401 → refresh(used) → replay ONCE → whatever comes back is final. */
  const request = async (retried = false) => {
    const used = w.access
    sends += 1
    const status = 401                                // the server rejects every token: worst case
    if (status === 401 && !retried) {
      const r = await w.refresher.refresh(used)
      if (r.ok) return request(true)
    }
    return status
  }
  assert.equal(await request(), 401)
  assert.equal(sends, 2, 'first try plus one replay')
  assert.equal(w.calls, 1)
})

test('a signed-out store never reports a stale 401, and a refresh that adopts nothing leaves no in-flight state', async () => {
  const w = world({ access: '' })
  const p = w.refresher.refresh('A1')
  assert.equal(w.calls, 1, 'no current token: this is not a stale 401')
  w.settle({ ok: false, reason: 'rejected', code: 'AUTH_REFRESH_TOKEN_MISSING' })
  await p; await tick()
  assert.equal(w.refresher.isRefreshing(), false)
})

test('classifyRefreshResponse: only a real refusal ends the session', () => {
  const ok = classifyRefreshResponse(200, { accessToken: 'A2', refreshToken: 'R2', expiresIn: 3600 })
  assert.deepEqual([ok.ok, ok.tokens], [true, { accessToken: 'A2', refreshToken: 'R2' }])
  assert.deepEqual(classifyRefreshResponse(200, { accessToken: 'A2' }).tokens, { accessToken: 'A2', refreshToken: null })

  for (const code of ['AUTH_REFRESH_TOKEN_EXPIRED', 'AUTH_REFRESH_TOKEN_INVALID', 'AUTH_REFRESH_TOKEN_MISSING', 'AUTH_REFRESH_TOKEN_NOT_FOUND', 'AUTH_REFRESH_TOKEN_REUSED']) {
    assert.deepEqual(classifyRefreshResponse(401, { errorCode: code }), { ok: false, reason: 'rejected', code })
    assert.deepEqual(classifyRefreshResponse(400, { errorCode: code }), { ok: false, reason: 'rejected', code }, 'the code decides, whatever the status')
  }
  assert.deepEqual(classifyRefreshResponse(401, null), { ok: false, reason: 'rejected', code: null })
  assert.deepEqual(classifyRefreshResponse(403, { error: 'ACCOUNT_DISABLED' }), { ok: false, reason: 'rejected', code: 'ACCOUNT_DISABLED' })

  /* Unreachable: the user stays signed in. */
  for (const s of [408, 425, 429, 500, 502, 503, 504]) assert.equal(classifyRefreshResponse(s, null).reason, 'unreachable', String(s))
  assert.equal(classifyRefreshResponse(404, null).reason, 'unreachable', 'a proxy’s bare 404 is not the server refusing the token')
  assert.equal(classifyRefreshResponse(200, null).reason, 'unreachable', 'edge 24: a captive portal answers 200 with HTML')
  assert.equal(classifyRefreshResponse(200, { ok: true }).reason, 'unreachable')
  assert.equal(classifyRefreshResponse(200, ['accessToken']).reason, 'unreachable')
})

/* ============ §4.6 / §5.6 sign-out clean-up ============ */

const KEEP = { exact: ['nibras_lang_choice', 'ika_mock', INSTALL_MARKER], prefixes: ['device:'] }

test('acceptance 14: on sign-out everything is wiped except the written keep-list', () => {
  const keys = ['ika_token', 'ika_user', 'ika:compose-draft', 'ika:search:recents', 'ika_inbox_v2:ALL', 'ika_cache:query-state', 'nibras_lang_choice', 'ika_mock', 'device:reel-mute', INSTALL_MARKER, 'a_key_nobody_thought_about']
  assert.deepEqual(keysToWipe(keys, KEEP), ['a_key_nobody_thought_about', 'ika:compose-draft', 'ika:search:recents', 'ika_cache:query-state', 'ika_inbox_v2:ALL', 'ika_token', 'ika_user'])
  assert.deepEqual(keysToWipe([], KEEP), [])
  assert.deepEqual(keysToWipe(['x'], { exact: [], prefixes: [''] }), ['x'], 'an empty prefix keeps nothing')
})

test('edge 41: private data has an owner — only the same account keeps it', () => {
  assert.equal(ownerDecision('user-a', 'user-a'), 'keep')
  assert.equal(ownerDecision('user-a', 'user-b'), 'wipe')
  assert.equal(ownerDecision(null, 'user-b'), 'wipe', 'no marker: we can not prove whose data it is')
  assert.equal(ownerDecision('', 'user-b'), 'wipe')
  assert.equal(ownerDecision('user-a', null), 'wipe')
  assert.equal(ownerDecision('user-a', ''), 'wipe')
  assert.equal(ownerDecision(' user-a ', 'user-a'), 'keep')
})

test('§4.6: every clean-up step runs, in order, even when one throws or rejects', async () => {
  const ran = []
  const failed = runCleanup([
    { name: 'invalidate-refresh', run: () => { ran.push(1) } },
    { name: 'close-streams', run: () => { ran.push(2); throw new Error('socket already closed') } },
    { name: 'cancel-queries', run: () => { ran.push(3); return Promise.reject(new Error('late')) } },
    { name: 'clear-cache', run: () => { ran.push(4) } },
    { name: 'wipe-private', run: () => { ran.push(5) } },
  ])
  assert.deepEqual(ran, [1, 2, 3, 4, 5])
  assert.deepEqual(failed, ['close-streams'])
  await tick() // the rejected promise must not surface as an unhandled rejection
})

test('edge 10: a fresh install clears leftover Keychain secrets; an upgrade with a live session does not', () => {
  const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v) }, m } }
  let cleared = 0

  const fresh = store()
  assert.equal(clearSecretsOnFreshInstall(fresh, () => { cleared += 1 }, () => 'm1', () => false), true)
  assert.deepEqual([cleared, fresh.m.get(INSTALL_MARKER)], [1, 'm1'])
  assert.equal(clearSecretsOnFreshInstall(fresh, () => { cleared += 1 }, () => 'm2', () => false), false, 'second start: nothing happens')
  assert.deepEqual([cleared, fresh.m.get(INSTALL_MARKER)], [1, 'm1'])

  const upgrade = store()
  assert.equal(clearSecretsOnFreshInstall(upgrade, () => { cleared += 1 }, () => 'm3', () => true), false)
  assert.deepEqual([cleared, upgrade.m.get(INSTALL_MARKER)], [1, 'm3'], 'the marker is written, the session is kept')
})
