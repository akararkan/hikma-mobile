// Share brief §10–§13, §26: permission matrix, link parsing, send rules. Run: npm run test:share
import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { shareActions, anyShareAction, DEFAULT_SUBJECT } from '../shareOptions.ts'
import { parseIncomingLink, resolutionHref } from '../linkParse.ts'
import { MAX_RECIPIENTS, validateSelection, newIdempotencyKey, buildRequest, summarize, retryRequest, SendGuard } from '../shareSend.ts'
import { redirectPath, redirectSystemPath } from '../nativeIntent.ts'
import { parseGuestLink } from '../linkParse.ts'
import { actionsFromOptions, suggestionsFromResponse, resultFromSend, resolutionFromLink } from '../contract.ts'
import { openShare, onOpenShare, _resetShareBus, shareV2Enabled } from '../shareBus.ts'

/* ---------------- system URL → router path (§12.3) ---------------- */

/* ---------------- backend contract adapters (contract §5) ---------------- */

const S = (type, extra = {}) => ({ ...DEFAULT_SUBJECT, type, ...extra })
const flags = (a) => ['chat', 'story', 'copyLink', 'system', 'qr', 'save'].filter(k => a[k])

/* ---------------- permission matrix (§10.1) ---------------- */

const MATRIX = [
  ['public post', S('POST'), ['chat', 'story', 'copyLink', 'system']],
  ['public post, owner allows saving', S('POST', { allowSave: true }), ['chat', 'story', 'copyLink', 'system', 'save']],
  ['public post, owner disabled reshare to story', S('POST', { allowAddToStory: false }), ['chat', 'copyLink', 'system']],
  ['public reel', S('REEL'), ['chat', 'story', 'copyLink', 'system']],
  ['a Q&A question follows the public-post rules', S('QUESTION', { allowAddToStory: false }), ['chat', 'copyLink', 'system']],
  ['a pending Q&A question cannot be shared', S('QUESTION', { moderation: 'PENDING' }), []],
  ['friends-only post → chat only, no link', S('POST', { visibility: 'FRIENDS' }), ['chat']],
  ['friends-only reel → chat only, no link', S('REEL', { visibility: 'FRIENDS' }), ['chat']],
  ['my own story → chats only', S('STORY', { mine: true }), ['chat']],
  ['someone else\'s story the owner allows', S('STORY', { storyAllowsSend: true }), ['chat']],
  ['someone else\'s story, not allowed', S('STORY'), []],
  ['profile', S('PROFILE'), ['chat', 'copyLink', 'system']],
  ['tag page', S('TAG'), ['chat', 'copyLink', 'system']],
  ['a chat message is forwarded, not shared', S('MESSAGE'), []],
  ['pending post → nothing, even for the owner', S('POST', { moderation: 'PENDING', mine: true }), []],
  ['rejected reel → nothing', S('REEL', { moderation: 'REJECTED' }), []],
  ['pending story → nothing', S('STORY', { moderation: 'PENDING', mine: true }), []],
  ['private post of someone else → nothing', S('POST', { visibility: 'PRIVATE' }), []],
  ['sharing switched off by the owner → nothing for others', S('POST', { sharingAllowed: false }), []],
  ['sharing switched off, but I am the owner → I can still share my own post', S('POST', { sharingAllowed: false, mine: true }), ['chat', 'story', 'copyLink', 'system']],
]
for (const [name, subject, expected] of MATRIX) test(`share matrix: ${name}`, () => assert.deepEqual(flags(shareActions(subject)), expected))

test('share matrix: QR is Phase 3 — only with the flag, and never for friends-only, tags or stories', () => {
  assert.equal(shareActions(S('POST')).qr, false)
  assert.equal(shareActions(S('POST'), { qrEnabled: true }).qr, true)
  assert.equal(shareActions(S('PROFILE'), { qrEnabled: true }).qr, true)
  assert.equal(shareActions(S('TAG'), { qrEnabled: true }).qr, false)
  assert.equal(shareActions(S('POST', { visibility: 'FRIENDS' }), { qrEnabled: true }).qr, false)
})

test('share matrix: blocked cases explain themselves (reason codes)', () => {
  assert.equal(shareActions(S('POST', { moderation: 'PENDING' })).reason, 'NOT_APPROVED')
  assert.equal(shareActions(S('POST', { sharingAllowed: false })).reason, 'SHARING_OFF')
  assert.equal(shareActions(S('POST', { visibility: 'PRIVATE' })).reason, 'PRIVATE')
  assert.equal(shareActions(S('STORY')).reason, 'STORY_NOT_ALLOWED')
  assert.equal(shareActions(S('MESSAGE')).reason, 'FORWARD_ONLY')
  assert.equal(shareActions(S('POST')).reason, null)
})

test('share matrix: friends-only restricts the RECIPIENTS to people who can see it', () => {
  assert.equal(shareActions(S('POST', { visibility: 'FRIENDS' })).recipientsMustSeeIt, true)
  assert.equal(shareActions(S('POST')).recipientsMustSeeIt, false)
})

test('anyShareAction is false when nothing is offered', () => {
  assert.equal(anyShareAction(shareActions(S('POST', { moderation: 'REJECTED' }))), false)
  assert.equal(anyShareAction(shareActions(S('POST'))), true)
})

/* ---------------- incoming links (§12.1–§12.3) ---------------- */

const OK = [
  ['https post', 'https://nibras.example/p/Ab3dE9xYz', 'post', 'Ab3dE9xYz', '/p/[token]'],
  ['https reel', 'https://nibras.example/r/Q8wErTy12', 'reel', 'Q8wErTy12', '/r/[token]'],
  ['https profile', 'https://nibras.example/u/aryan', 'profile', 'aryan', '/u/[handle]'],
  ['profile with @', 'https://nibras.example/u/@dilan.k', 'profile', 'dilan.k', '/u/[handle]'],
  ['uppercase host', 'https://NIBRAS.example/p/Ab3dE9xYz', 'post', 'Ab3dE9xYz', '/p/[token]'],
  ['trailing slash and a port', 'https://nibras.example:443/p/Ab3dE9xYz/', 'post', 'Ab3dE9xYz', '/p/[token]'],
  ['uuid token (older servers mint the post id)', 'https://nibras.example/p/3f2b8c1e-9a4d-4c3b-8e7f-0a1b2c3d4e5f', 'post', '3f2b8c1e-9a4d-4c3b-8e7f-0a1b2c3d4e5f', '/p/[token]'],
  ['app scheme post', 'ikamobileapp://p/Ab3dE9xYz', 'post', 'Ab3dE9xYz', '/p/[token]'],
  ['app scheme reel', 'ikamobileapp://r/Q8wErTy12', 'reel', 'Q8wErTy12', '/r/[token]'],
  ['app scheme profile', 'ikamobileapp://u/aryan', 'profile', 'aryan', '/u/[handle]'],
]
for (const [name, url, kind, value, pathname] of OK) {
  test(`link: ${name}`, () => {
    const p = parseIncomingLink(url)
    assert.equal(p?.kind, kind); assert.equal(p?.value, value); assert.equal(p?.href.pathname, pathname)
  })
}

const BAD = [
  ['other host', 'https://evil.example/p/Ab3dE9xYz'],
  ['userinfo host trick', 'https://nibras.example@evil.test/p/Ab3dE9xYz'],
  ['look-alike host', 'https://nibras.example.evil.test/p/Ab3dE9xYz'],
  ['http (not https)', 'http://nibras.example/p/Ab3dE9xYz'],
  ['javascript scheme', 'javascript://nibras.example/p/Ab3dE9xYz'],
  ['other website page stays in the browser', 'https://nibras.example/about'],
  ['three segments', 'https://nibras.example/p/Ab3dE9xYz/extra'],
  ['one segment', 'https://nibras.example/p'],
  ['token too short', 'https://nibras.example/p/abc'],
  ['token with traversal', 'https://nibras.example/p/..%2F..%2Fetc'],
  ['bad handle', 'https://nibras.example/u/a'],
  ['empty', ''],
  ['not a string', null],
  ['absurdly long', 'https://nibras.example/p/' + 'a'.repeat(3000)],
]
for (const [name, url] of BAD) test(`link rejected: ${name}`, () => assert.equal(parseIncomingLink(url), null))

test('link: a custom host list is honoured; the opaque ref is kept only when well-formed', () => {
  assert.equal(parseIncomingLink('https://nibras.app/p/Ab3dE9xYz', ['nibras.app'])?.kind, 'post')
  assert.equal(parseIncomingLink('https://nibras.example/p/Ab3dE9xYz', ['nibras.app']), null)
  assert.equal(parseIncomingLink('https://nibras.example/p/Ab3dE9xYz?ref=a1-b_2')?.ref, 'a1-b_2')
  assert.equal(parseIncomingLink('https://nibras.example/p/Ab3dE9xYz?ref=<script>')?.ref, null)
})

test('link resolution → route; unavailable (deleted/private/blocked) → the calm screen', () => {
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'POST', id: '9' }), { pathname: '/post/9' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'REEL', id: '4' }), { pathname: '/reels/4' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'PROFILE', id: 'u1' }), { pathname: '/user/u1' })
  assert.deepEqual(resolutionHref({ status: 'unavailable' }), { pathname: '/content-unavailable' })
})

/* ---------------- sending (§11.2, §13.2, §26) ---------------- */

test('selection: 1–10 ok, 0 empty, 11 too many (the sheet stays open)', () => {
  assert.deepEqual(validateSelection(0), { ok: false, reason: 'EMPTY' })
  assert.deepEqual(validateSelection(1), { ok: true })
  assert.deepEqual(validateSelection(MAX_RECIPIENTS), { ok: true })
  assert.deepEqual(validateSelection(11), { ok: false, reason: 'TOO_MANY' })
  assert.deepEqual(validateSelection(4, 3), { ok: false, reason: 'TOO_MANY' })
})

test('idempotency key: RFC-4122 v4 shape, deterministic with an injected source, unique with Math.random', () => {
  let n = 0
  const key = newIdempotencyKey(() => ((n++ * 7) % 16) / 16)
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.notEqual(newIdempotencyKey(), newIdempotencyKey())
})

test('request: dedupes recipients, trims and caps the message, omits an empty one', () => {
  const r = buildRequest({ type: 'REEL', id: '5521' }, [{ type: 'USER', id: '1' }, { type: 'USER', id: '1' }, { type: 'GROUP', id: '1' }], '  Watch this  ', 'k1')
  assert.deepEqual(r, { contentType: 'REEL', contentId: '5521', recipients: [{ type: 'USER', id: '1' }, { type: 'GROUP', id: '1' }], message: 'Watch this', idempotencyKey: 'k1' })
  assert.equal('message' in buildRequest({ type: 'POST', id: '1' }, [{ type: 'USER', id: '1' }], '   ', 'k'), false)
  assert.equal(buildRequest({ type: 'POST', id: '1' }, [{ type: 'USER', id: '1' }], 'x'.repeat(900), 'k').message.length, 500)
})

const R = (id) => ({ type: 'USER', id })
test('result: 3 recipients, one blocked → partial 2 of 3, the excluded one is NOT offered a retry', () => {
  const s = summarize({ results: [{ recipient: R('1'), status: 'SENT' }, { recipient: R('2'), status: 'SENT' }, { recipient: R('3'), status: 'EXCLUDED', reason: 'BLOCKED' }] })
  assert.deepEqual(s, { kind: 'partial', sent: 2, total: 3, failed: [], excluded: [R('3')] })
  assert.equal(retryRequest({ contentType: 'POST', contentId: '1', recipients: [R('1')], idempotencyKey: 'k' }, s), null)
})

test('result: all sent / none sent', () => {
  assert.deepEqual(summarize({ results: [{ recipient: R('1'), status: 'SENT' }] }), { kind: 'all', sent: 1 })
  assert.equal(summarize({ results: [{ recipient: R('1'), status: 'FAILED' }] }).kind, 'none')
  assert.equal(summarize({ results: [] }).kind, 'none')
})

test('retry: only the failed recipients, under the SAME idempotency key', () => {
  const prev = { contentType: 'POST', contentId: '9', recipients: [R('1'), R('2'), R('3')], idempotencyKey: 'abc' }
  const s = summarize({ results: [{ recipient: R('1'), status: 'SENT' }, { recipient: R('2'), status: 'FAILED' }, { recipient: R('3'), status: 'FAILED', code: 'RATE' }] })
  const retry = retryRequest(prev, s)
  assert.deepEqual(retry.recipients, [R('2'), R('3')])
  assert.equal(retry.idempotencyKey, 'abc')
})

test('double tap on Send: one in-flight request per key; a later send with the same key runs again', async () => {
  const g = new SendGuard()
  let calls = 0
  const start = () => new Promise(res => setTimeout(() => { calls++; res('ok') }, 5))
  const [a, b] = await Promise.all([g.run('k', start), g.run('k', start)])
  assert.equal(calls, 1); assert.equal(a, 'ok'); assert.equal(b, 'ok')
  await g.run('k', start)
  assert.equal(calls, 2)
})

test('native intent: our share paths open the matching in-app route', () => {
  assert.equal(redirectPath('https://nibras.example/p/Ab3dE9xYz'), '/p/Ab3dE9xYz')
  assert.equal(redirectPath('https://nibras.example/r/Q8wErTy12?ref=a1'), '/r/Q8wErTy12?ref=a1')
  assert.equal(redirectPath('https://nibras.example/u/aryan'), '/u/aryan')
})

test('native intent: any other page on our domain goes to the home route, never opens deep', () => {
  assert.equal(redirectPath('https://nibras.example/billing'), '/')
  assert.equal(redirectPath('https://nibras.example/p/x'), '/')
  assert.equal(redirectPath('https://nibras.example/v/Q8wErTy12'), '/')
})

test('native intent: the dev-client launch URL, the app scheme and notification routes pass through untouched', () => {
  assert.equal(redirectPath('exp+hikma-mobile://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8082'), 'exp+hikma-mobile://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8082')
  assert.equal(redirectPath('ikamobileapp://p/Ab3dE9xYz'), 'ikamobileapp://p/Ab3dE9xYz')
  assert.equal(redirectPath('/chat/c1?m=9'), '/chat/c1?m=9')
  assert.equal(redirectPath('https://elsewhere.test/p/Ab3dE9xYz'), 'https://elsewhere.test/p/Ab3dE9xYz')
})

test('native intent: a malformed value never throws', () => {
  assert.equal(redirectSystemPath({ path: undefined, initial: true }), '/')
  assert.equal(redirectSystemPath({ path: 'https://nibras.example/p/%E0%A4%A', initial: false }), '/')
})

test('contract: options → allowed actions, friends-only copyLink reason, server max recipients', () => {
  const a = actionsFromOptions({ shareable: true, allowed: { sendInApp: true, addToStory: false, copyLink: false, systemShare: false, qr: false, save: false }, reasons: { copyLink: 'FRIENDS_ONLY' }, maxRecipients: 8 })
  assert.deepEqual(flags(a), ['chat'])
  assert.equal(a.recipientsMustSeeIt, true); assert.equal(a.maxRecipients, 8)
})

test('contract: an unshareable item turns everything off and keeps a reason', () => {
  const a = actionsFromOptions({ shareable: false, unavailableReason: 'SHARING_DISABLED', allowed: { sendInApp: true, copyLink: true } })
  assert.deepEqual(flags(a), []); assert.equal(a.reason, 'SHARING_OFF')
  assert.equal(actionsFromOptions({ shareable: false, unavailableReason: 'NOT_APPROVED' }).reason, 'NOT_APPROVED')
  assert.equal(actionsFromOptions(null).chat, false)
})

test('contract: suggestions flatten people then groups; group id is the conversation id', () => {
  const s = suggestionsFromResponse({ people: [{ id: 'u1', username: 'dilan', fullName: 'Dilan', profileImage: 'x' }], groups: [{ conversationId: 'c9', title: 'Family', avatar: null }] })
  assert.deepEqual(s.map(x => [x.recipient.type, x.recipient.id, x.name, !!x.isGroup]), [['USER', 'u1', 'Dilan', false], ['GROUP', 'c9', 'Family', true]])
  assert.deepEqual(suggestionsFromResponse(null), [])
})

test('contract: send results — SENT/REQUEST are sent, BLOCKED/CANNOT_VIEW/NOT_ALLOWED excluded, RATE_LIMITED/FAILED retryable', () => {
  const res = resultFromSend({ results: [
    { type: 'USER', id: '1', status: 'SENT' }, { type: 'USER', id: '2', status: 'REQUEST' }, { type: 'USER', id: '3', status: 'BLOCKED' },
    { type: 'USER', id: '4', status: 'CANNOT_VIEW' }, { type: 'GROUP', id: '5', status: 'RATE_LIMITED' }, { type: 'USER', id: '6', status: 'FAILED' },
  ] })
  assert.deepEqual(res.results.map(r => r.status), ['SENT', 'SENT', 'EXCLUDED', 'EXCLUDED', 'FAILED', 'FAILED'])
  const s = summarize(res)
  assert.equal(s.kind, 'partial'); assert.equal(s.sent, 2); assert.equal(s.failed.length, 2); assert.equal(s.excluded.length, 2)
})

test('contract: links — available → ok with type; anything else → unavailable (no detail)', () => {
  assert.deepEqual(resolutionFromLink({ available: true, contentType: 'REEL', contentId: 'r1' }), { status: 'ok', type: 'REEL', id: 'r1' })
  assert.deepEqual(resolutionFromLink({ available: true, contentType: 'post', contentId: 'p1' }), { status: 'ok', type: 'POST', id: 'p1' })
  assert.deepEqual(resolutionFromLink({ available: false }), { status: 'unavailable' })
  assert.deepEqual(resolutionFromLink({ available: true, contentType: 'STORY', contentId: 's' }), { status: 'unavailable' })
  assert.deepEqual(resolutionFromLink(null), { status: 'unavailable' })
})

/* ---------------- share bus ---------------- */

test('bus: an open request made BEFORE the host subscribes is delivered when it attaches (once)', () => {
  _resetShareBus()
  openShare({ type: 'POST', id: 'p1' })
  const got = []
  const off = onOpenShare(t => got.push(t.id))
  assert.deepEqual(got, ['p1'])
  const got2 = []
  const off2 = onOpenShare(t => got2.push(t.id))
  assert.deepEqual(got2, [])                          // already delivered: not replayed to a second listener
  openShare({ type: 'REEL', id: 'r2' })
  assert.deepEqual(got, ['p1', 'r2']); assert.deepEqual(got2, ['r2'])
  off(); off2()
})

test('bus: after unsubscribe a new request is held again; the flag is on unless set to "off"', () => {
  _resetShareBus()
  const off = onOpenShare(() => {}); off()
  openShare({ type: 'POST', id: 'p9' })
  const got = []; const off3 = onOpenShare(t => got.push(t.id)); off3()
  assert.deepEqual(got, ['p9'])
  assert.equal(shareV2Enabled(undefined), true); assert.equal(shareV2Enabled('on'), true); assert.equal(shareV2Enabled('off'), false); assert.equal(shareV2Enabled('OFF'), false)
})


test('guest links: the public pages open in the app through the guest route table', () => {
  assert.equal(redirectPath('https://nibras.example/reels/abc123'), '/reels/abc123')
  assert.equal(redirectPath('https://nibras.example/reels'), '/reels')
  assert.equal(redirectPath('https://nibras.example/tags/travel'), '/tags/travel')
  assert.equal(redirectPath('https://nibras.example/about'), '/about')
  assert.equal(redirectPath('https://nibras.example/terms'), '/terms')
  assert.equal(redirectPath('https://nibras.example/privacy'), '/privacy')
  assert.equal(redirectPath('https://nibras.example/help'), '/help')
  assert.equal(redirectPath('https://nibras.example/shop'), '/shop')
  assert.equal(redirectPath('https://nibras.example/shop/p-1'), '/shop/p-1')
  assert.equal(redirectPath('https://nibras.example/store/s_9'), '/store/s_9')
  assert.equal(redirectPath('ikamobileapp://reels/abc123'), 'ikamobileapp://reels/abc123')      // the app's own scheme is passed through unchanged
})

test('guest links: hostile shapes never open deep', () => {
  for (const url of [
    'https://nibras.example/reels/../chats', 'https://nibras.example/reels/%2e%2e', 'https://nibras.example/reels/a%2Fb',
    'https://nibras.example/reels/abc/extra', 'https://nibras.example/reels/' + 'a'.repeat(65), 'https://nibras.example/tags/bad tag',
    'https://nibras.example@evil.test/reels/abc', 'https://evil.test/reels/abc', 'https://nibras.example/chats', 'https://nibras.example/me',

  ]) {
    const out = redirectPath(url)
    assert.ok(out === '/' || out === url, `${url} -> ${out}`)
    assert.equal(parseGuestLink(url), null, url)
  }
})

test('link resolution for a guest: a profile opens by username, research is not public, posts and reels are the same', () => {
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'PROFILE', id: 'u1', handle: 'aso.karim' }, true), { pathname: '/u/aso.karim' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'PROFILE', id: 'u1' }, true), { pathname: '/content-unavailable' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'RESEARCH', id: 'r1' }, true), { pathname: '/content-unavailable' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'REEL', id: 'r1' }, true), { pathname: '/reels/r1' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'POST', id: 'p1' }, true), { pathname: '/post/p1' })
  assert.deepEqual(resolutionHref({ status: 'ok', type: 'PROFILE', id: 'u1', handle: 'aso' }), { pathname: '/user/u1' }, 'a member keeps the id route')
  assert.deepEqual(resolutionHref({ status: 'unavailable' }, true), { pathname: '/content-unavailable' })
})

/* ---------------- the REAL link answers (dev backend, 2026-12-29; guest fixtures) ---------------- */
const LIVE = JSON.parse(readFileSync(new URL('../../../guest/services/__tests__/fixtures/live-2026-12-29.json', import.meta.url), 'utf8'))

test('live GET /posts/{id}/share-link: the short URL parses back to the same token and kind', () => {
  const sl = LIVE.shareLink
  assert.deepEqual(Object.keys(sl).sort(), ['canonicalUrl', 'shareCount', 'shortUrl', 'token'])
  const p = parseIncomingLink(sl.shortUrl)
  assert.equal(p.kind, 'reel'); assert.equal(p.value, sl.token); assert.deepEqual(p.href, { pathname: '/r/[token]', params: { token: sl.token } })
})

test('live GET /links/{token}: a reel and a post resolve, and a guest lands on the guest routes', () => {
  assert.deepEqual(resolutionFromLink(LIVE.linkReel), { status: 'ok', type: 'REEL', id: LIVE.linkReel.contentId })
  assert.deepEqual(resolutionFromLink(LIVE.linkPost), { status: 'ok', type: 'POST', id: LIVE.linkPost.contentId })
  assert.deepEqual(resolutionHref(resolutionFromLink(LIVE.linkReel), true), { pathname: `/reels/${LIVE.linkReel.contentId}` })
  assert.deepEqual(resolutionHref(resolutionFromLink(LIVE.linkPost), true), { pathname: `/post/${LIVE.linkPost.contentId}` })
  /* the post's owner is NOT a profile to open: only a PROFILE answer takes summary.authorUsername as the handle */
  assert.equal(resolutionFromLink(LIVE.linkPost).handle, undefined)
  assert.deepEqual(resolutionFromLink({ ...LIVE.linkPost, contentType: 'PROFILE' }).handle, 'dr_fatima_elfassi')
})

test('live 404 body of an unknown token (no available field) is unavailable', () => {
  assert.deepEqual(resolutionFromLink({ status: 404, errorCode: 'LINK_NOT_FOUND', code: 'LINK_NOT_FOUND' }), { status: 'unavailable' })
})
