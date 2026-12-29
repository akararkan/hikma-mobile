/* Guest mode, owners (docs/guest/BRIEF.md 5.2, AC20): the two switches in Settings > Privacy and the one-time notice.
   The API calls against a fake transport (path, method, partial body), the switch rules, the notice decision, the strings, the
   privacy and shape of the sources. Run by `npm run test:guest`. */
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMeApi } from '../../../signup/api/meApi.ts'
import { OWNER_GUEST_STRINGS, ownerText, ownerTextFor } from '../ownerStrings.ts'
import { applyOptimistic, ownerSwitchView, switchPatch, tapIgnored } from '../ownerSwitches.ts'
import { closeNotice, feedNotice, getNotice, neededOf, noticeVisible, resetNotice, subscribeNotice } from '../guestNotice.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const read = f => readFileSync(join(root, f), 'utf8')
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1')
const fake = answer => {
  const calls = []
  return { calls, call: async (method, path, body) => { calls.push({ method, path, body }); return answer(method, path, body) } }
}
beforeEach(() => resetNotice())

/* ---------- API ---------- */
test('the onboarding answer carries guestNotice.needed; an old server without it answers just the step', async () => {
  const t = fake(() => ({ step: null, guestNotice: { needed: true } }))
  assert.deepEqual(await createMeApi(t).getOnboarding(), { ok: true, value: { step: null, guestNeeded: true } })
  assert.deepEqual(t.calls[0], { method: 'GET', path: '/api/v1/me/onboarding', body: undefined })
  assert.deepEqual(await createMeApi(fake(() => ({ step: 'avatar', guestNotice: { needed: false } }))).getOnboarding(), { ok: true, value: { step: 'avatar', guestNeeded: false } })
  assert.deepEqual(await createMeApi(fake(() => ({ step: null }))).getOnboarding(), { ok: true, value: { step: null } })
  assert.deepEqual(await createMeApi(fake(() => ({ step: null, guestNotice: { needed: 'yes' } }))).getOnboarding(), { ok: true, value: { step: null } })
})

test('the ack is POST /me/guest-notice/ack; a failure is an answer, not a throw', async () => {
  const t = fake(() => ({ needed: false }))
  assert.deepEqual(await createMeApi(t).ackGuestNotice(), { ok: true, value: true })
  assert.deepEqual(t.calls[0], { method: 'POST', path: '/api/v1/me/guest-notice/ack', body: {} })
  const r = await createMeApi(fake(() => { throw Object.assign(new Error('x'), { status: 500 }) })).ackGuestNotice()
  assert.equal(r.ok, false)
})

test('the switches go through /settings/discovery as a PUT of ONE key (partial body)', () => {
  const src = code('src/features/settings/services/settings.js')
  assert.match(src, /update\(body\) \{ return http\.put\('\/api\/v1\/settings\/discovery', body\) \}/)
  assert.deepEqual(switchPatch('guestVisible', false), { guestVisible: false })
  assert.deepEqual(switchPatch('searchIndexable', true), { searchIndexable: true })
  const screen = code('src/features/settings/screens/SettingsPrivacyScreen.tsx')
  assert.match(screen, /api\.settings\.discovery\.update\(patch\)/)
  assert.match(screen, /api\.settings\.discovery\.get\(\)/)
})

/* ---------- switch rules ---------- */
test('a public account with both on: both rows on and enabled, "Takes effect" line', () => {
  assert.deepEqual(ownerSwitchView({ guestVisible: true, searchIndexable: true }, false), { guestOn: true, searchOn: true, guestDisabled: false, searchDisabled: false, note: '' })
})

test('guest off: the search row is off and disabled, with the explanation', () => {
  const v = ownerSwitchView({ guestVisible: false, searchIndexable: true }, false)
  assert.equal(v.guestOn, false); assert.equal(v.guestDisabled, false)
  assert.equal(v.searchOn, false); assert.equal(v.searchDisabled, true)
  assert.equal(v.note, 'needsGuest')
  assert.equal(tapIgnored('searchIndexable', v), true)
  assert.equal(tapIgnored('guestVisible', v), false)
})

test('a private account: both rows off and disabled, with the private line', () => {
  const v = ownerSwitchView({ guestVisible: true, searchIndexable: true }, true)
  assert.deepEqual(v, { guestOn: false, searchOn: false, guestDisabled: true, searchDisabled: true, note: 'private' })
  assert.equal(tapIgnored('guestVisible', v), true)
  assert.equal(ownerText('en', 'private.note'), 'Private accounts are never shown to people who aren’t signed in')
})

test('unknown private state or missing fields read as the defaults', () => {
  assert.equal(ownerSwitchView({}, undefined).guestOn, true)
  assert.equal(ownerSwitchView(null, undefined).searchDisabled, false)
})

test('switchPatch refuses an unknown key', () => { assert.throws(() => switchPatch('indexable', true)) })

test('optimistic update: guest off shows search off too, and the input is untouched', () => {
  const before = { guestVisible: true, searchIndexable: true, byQr: true }
  assert.deepEqual(applyOptimistic(before, { guestVisible: false }), { guestVisible: false, searchIndexable: false, byQr: true })
  assert.equal(before.guestVisible, true)
  assert.deepEqual(applyOptimistic(before, { searchIndexable: false }), { guestVisible: true, searchIndexable: false, byQr: true })
})

/* ---------- the notice decision ---------- */
test('only an exact needed:true shows the notice (true / false / undefined)', () => {
  const base = { step: null, pathname: '/' }
  assert.equal(noticeVisible({ ...base, needed: true }), true)
  for (const needed of [false, undefined, null, 'true', 1]) assert.equal(noticeVisible({ ...base, needed }), false, String(needed))
  assert.equal(neededOf({ guestNotice: { needed: true } }), true)
  assert.equal(neededOf({ guestNotice: { needed: 'true' } }), undefined)
  assert.equal(neededOf(null), undefined)
})

test('never when already closed, while an onboarding step waits, or on a sign-up page', () => {
  assert.equal(noticeVisible({ needed: true, step: null, pathname: '/', acked: true }), false)
  assert.equal(noticeVisible({ needed: true, step: 'interests', pathname: '/' }), false)
  assert.equal(noticeVisible({ needed: true, step: null, pathname: '/sign-up/interests' }), false)
  assert.equal(noticeVisible({ needed: true, step: null, pathname: '/sign-in' }), false)
  assert.equal(noticeVisible({ needed: true, step: null, pathname: '/settings/privacy' }), true)
})

test('the store: feed, close for good, forget, and a failed call shows nothing', () => {
  feedNotice(true, null)
  assert.equal(noticeVisible({ ...getNotice(), pathname: '/' }), true)
  let hits = 0
  const off = subscribeNotice(() => { hits++ })
  closeNotice()
  assert.equal(noticeVisible({ ...getNotice(), pathname: '/' }), false)
  assert.ok(hits >= 1); off()
  feedNotice(true, null)                       // a second answer in the same launch does not bring it back
  assert.equal(noticeVisible({ ...getNotice(), pathname: '/' }), false)
  resetNotice()                                // the session ended: the next person starts clean
  assert.equal(getNotice().acked, false)
  feedNotice(undefined, null)                  // a failed or old-server answer
  assert.equal(noticeVisible({ ...getNotice(), pathname: '/' }), false)
})

/* ---------- strings ---------- */
test('the brief\'s texts, English only, none empty; another language shows English', () => {
  for (const [k, row] of Object.entries(OWNER_GUEST_STRINGS)) {
    assert.ok(row.en.trim().length > 3, k)
    assert.deepEqual(Object.keys(row).filter(l => l !== 'en'), [], `${k} has a translation draft`)
  }
  assert.equal(ownerText('en', 'guest.title'), 'Show my profile and posts to people who aren’t signed in')
  assert.equal(ownerText('en', 'search.title'), 'Let search engines show my profile and posts')
  assert.equal(ownerText('en', 'timing'), 'Takes effect within a minute')
  assert.equal(ownerText('en', 'notice.text'), 'People who aren’t signed in can now see your public profile and posts. Change this in Settings.')
  assert.equal(ownerText('en', 'notice.open'), 'Open settings')
  assert.equal(ownerText('en', 'notice.gotIt'), 'Got it')
  for (const lang of ['ar', 'ckb', 'kmr']) assert.equal(ownerText(lang, 'notice.gotIt'), 'Got it')
  assert.equal(ownerTextFor('ar-IQ', 'notice.gotIt'), 'Got it')
})

test('every key the screens ask for exists', () => {
  for (const f of ['src/features/guest/components/GuestNoticeHost.tsx', 'src/features/settings/screens/SettingsPrivacyScreen.tsx', 'src/features/settings/screens/SettingsDiscoveryScreen.tsx']) {
    const keys = [...code(f).matchAll(/\bot\('([^']+)'\)|\bt\('(notice\.[^']+)'\)/g)].map(m => m[1] ?? m[2])
    assert.ok(keys.length > 0, f)
    for (const k of keys) assert.ok(Object.hasOwn(OWNER_GUEST_STRINGS, k), `${f}: ${k}`)
  }
})

/* ---------- privacy, shape and wiring ---------- */
test('nothing logs; no rounded corners are set by hand', () => {
  for (const f of ['src/features/guest/lib/ownerStrings.ts', 'src/features/guest/lib/ownerSwitches.ts', 'src/features/guest/lib/guestNotice.ts', 'src/features/guest/lib/useOwnerText.ts', 'src/features/guest/components/GuestNoticeHost.tsx']) {
    const c = code(f)
    assert.ok(!/\bconsole\s*\./.test(c), `${f} uses console`)
    assert.ok(!/\b(netLog|logApiError|logger|analytics|telemetry|Sentry|crashlytics)\b/i.test(c), `${f} logs or tracks`)
    assert.ok(!/borderRadius|radius\./.test(c), `${f} sets its own corners`)
  }
})

test('the sheet is mounted in the signed-in stack and fed by the one onboarding question', () => {
  const layout = code('src/app/(app)/_layout.tsx')
  const at = layout.indexOf('<GuestNoticeHost />')
  assert.ok(at > 0 && at > layout.indexOf('<ChatProvider>'), 'inside the signed-in provider')
  assert.ok(at < layout.indexOf('function GuestShell'), 'not in the guest shell')
  const hook = code('src/features/signup/hooks/useOnboardingResume.ts')
  assert.match(hook, /feedNotice\(r\.value\.guestNeeded, r\.value\.step\)/)
  assert.equal((hook.match(/getOnboarding\(/g) || []).length, 1)
  const host = code('src/features/guest/components/GuestNoticeHost.tsx')
  assert.match(host, /ackGuestNotice\(\)\.catch/)
  assert.match(host, /router\.push\('\/settings\/privacy'\)/)
})
