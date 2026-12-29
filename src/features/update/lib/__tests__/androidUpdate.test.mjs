import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createAndroidUpdate, PLAY_UNAVAILABLE } from '../androidUpdate.ts'
import { performUpdate } from '../updateActions.ts'

const ids = { appleId: '', androidPackage: 'com.ika.mobile' }
const info = (o = {}) => ({ availability: 'available', installStatus: 'none', immediateAllowed: true, flexibleAllowed: true, ...o })

function fakeNative(o = {}) {
  const handlers = {}
  const calls = []
  return {
    calls, handlers,
    async getUpdateInfo() { calls.push('info'); if (o.infoThrows) throw new Error('no play'); if (o.infoHangs) return new Promise(() => {}); return o.info ?? info() },
    async startFlexible() { calls.push('flexible'); return o.flexible ?? 'accepted' },
    async startImmediate() { calls.push('immediate'); return o.immediate ?? 'accepted' },
    async completeUpdate() { calls.push('complete') },
    addListener(name, cb) { handlers[name] = cb; return { remove() {} } },
  }
}
const opener = (fails = []) => { const urls = []; return { urls, open: async u => { urls.push(u); if (fails.includes(urls.length)) throw new Error('x') } } }

test('FAIL SOFT: with no native module every call answers unavailable, the store state is unknown, nothing throws', async () => {
  const a = createAndroidUpdate(null)
  assert.deepEqual(await a.info(), PLAY_UNAVAILABLE)
  assert.equal(await a.startFlexible(), 'unavailable'); assert.equal(await a.startImmediate(), 'unavailable')
  assert.equal(await a.complete(), false)
  assert.equal(a.isNative(), false)
  await a.resume()
  assert.equal(a.getDownload().phase, 'idle')
})

test('the Play answer maps to available / none / unavailable; errors and a hung Play are unavailable (3 s cap)', async () => {
  assert.equal((await createAndroidUpdate(fakeNative()).info()).status, 'available')
  assert.equal((await createAndroidUpdate(fakeNative({ info: info({ availability: 'none' }) })).info()).status, 'none')
  assert.equal((await createAndroidUpdate(fakeNative({ info: info({ availability: 'unknown' }) })).info()).status, 'unavailable')
  assert.equal((await createAndroidUpdate(fakeNative({ infoThrows: true })).info()).status, 'unavailable')
  assert.equal((await createAndroidUpdate(fakeNative({ infoHangs: true }), 30).info()).status, 'unavailable')
  const none = await createAndroidUpdate(fakeNative({ info: info({ availability: 'none' }) })).info()
  assert.equal(none.immediateAllowed, false); assert.equal(none.flexibleAllowed, false)     // nothing to start when Play offers nothing
})

test('force: immediate first; cancelled leaves the force screen; failed falls back to flexible, then to the store link', async () => {
  const n1 = fakeNative(); const o1 = opener()
  assert.deepEqual(await performUpdate('force', { platform: 'android', ids, opener: o1, android: createAndroidUpdate(n1) }), { kind: 'play_started' })
  assert.deepEqual(n1.calls, ['info', 'immediate']); assert.equal(o1.urls.length, 0)
  const n2 = fakeNative({ immediate: 'cancelled' })
  assert.deepEqual(await performUpdate('force', { platform: 'android', ids, opener: opener(), android: createAndroidUpdate(n2) }), { kind: 'play_cancelled' })
  const n3 = fakeNative({ immediate: 'failed' })
  assert.deepEqual(await performUpdate('force', { platform: 'android', ids, opener: opener(), android: createAndroidUpdate(n3) }), { kind: 'play_started' })
  assert.deepEqual(n3.calls, ['info', 'immediate', 'flexible'])
  const n4 = fakeNative({ immediate: 'failed', flexible: 'failed' }); const o4 = opener()
  const r4 = await performUpdate('force', { platform: 'android', ids, opener: o4, android: createAndroidUpdate(n4) })
  assert.deepEqual(r4, { kind: 'store', result: 'opened' }); assert.deepEqual(o4.urls, ['market://details?id=com.ika.mobile'])
})

test('soft and nudge: flexible (never the blocking flow); when Play does not allow it, the store link', async () => {
  const n = fakeNative()
  assert.deepEqual(await performUpdate('soft', { platform: 'android', ids, opener: opener(), android: createAndroidUpdate(n) }), { kind: 'play_started' })
  assert.deepEqual(n.calls, ['info', 'flexible'])
  const n2 = fakeNative({ info: info({ flexibleAllowed: false }) }); const o2 = opener()
  assert.equal((await performUpdate('nudge', { platform: 'android', ids, opener: o2, android: createAndroidUpdate(n2) })).kind, 'store')
  assert.equal(n2.calls.includes('immediate'), false)
})

test('no Play at all (sideload, AppGallery, emulator, module not built yet): the store link path, market then https', async () => {
  const o = opener([1])
  const r = await performUpdate('force', { platform: 'android', ids, opener: o, android: createAndroidUpdate(null) })
  assert.deepEqual(r, { kind: 'store', result: 'fallback' })
  assert.deepEqual(o.urls, ['market://details?id=com.ika.mobile', 'https://play.google.com/store/apps/details?id=com.ika.mobile'])
  const bad = await performUpdate('force', { platform: 'android', ids: { ...ids, androidPackage: 'x' }, opener: opener(), android: createAndroidUpdate(null) })
  assert.deepEqual(bad, { kind: 'store', result: 'unavailable' })
})

test('iOS goes straight to the App Store link and never asks Play', async () => {
  const n = fakeNative(); const o = opener()
  const r = await performUpdate('soft', { platform: 'ios', ids: { appleId: '1234567890', androidPackage: '' }, opener: o, android: createAndroidUpdate(n) })
  assert.deepEqual(r, { kind: 'store', result: 'opened' })
  assert.deepEqual(n.calls, [])
  assert.deepEqual(o.urls, ['itms-apps://apps.apple.com/app/id1234567890'])
})

test('the flexible download: progress, downloaded (Restart), failure; resume shows Restart again after a kill', async () => {
  const n = fakeNative()
  const a = createAndroidUpdate(n)
  let changes = 0; a.subscribe(() => { changes++ })
  await a.startFlexible()
  assert.deepEqual(a.getDownload(), { phase: 'downloading', percent: 0 })
  n.handlers.onUpdateProgress({ bytesDownloaded: 50, totalBytes: 200 })
  assert.deepEqual(a.getDownload(), { phase: 'downloading', percent: 25 })
  n.handlers.onUpdateProgress({ bytesDownloaded: 200, totalBytes: 200 })
  assert.equal(a.getDownload().percent, 99)                                   // never 100 before it is really downloaded
  n.handlers.onUpdateProgress({ bytesDownloaded: 'x', totalBytes: 0 })
  assert.equal(a.getDownload().percent, 0)
  n.handlers.onUpdateDownloaded({})
  assert.deepEqual(a.getDownload(), { phase: 'downloaded', percent: 100 })
  assert.ok(changes >= 3)
  assert.equal(await a.complete(), true); assert.ok(n.calls.includes('complete'))
  a.dismissDownloaded(); assert.equal(a.getDownload().phase, 'idle')
  n.handlers.onUpdateFailed({}); assert.equal(a.getDownload().phase, 'failed')
  // E20: the app was killed during/after the download: the next launch sees "downloaded" from Play
  const k = fakeNative({ info: info({ installStatus: 'downloaded' }) })
  const b = createAndroidUpdate(k)
  await b.resume()
  assert.equal(b.getDownload().phase, 'downloaded')
})

test('resume on foreground: an unfinished immediate update is started again', async () => {
  const n = fakeNative({ info: info({ availability: 'in_progress' }) })
  const a = createAndroidUpdate(n)
  await a.resume()
  await new Promise(r => setTimeout(r, 5))
  assert.ok(n.calls.includes('immediate'))
})

test("Play's own priority number and staleness days are NEVER read (TypeScript and Kotlin)", () => {
  for (const rel of ['../androidUpdate.ts', '../updateActions.ts', '../engine.ts', '../../../../../modules/app-update/android/src/main/java/expo/modules/appupdate/AppUpdateModule.kt']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(src, /updatePriority|clientVersionStalenessDays|staleness|priority/i, rel)
  }
})

test('the Play dependency is declared ONLY inside the module, at 2.1.0', () => {
  const gradle = readFileSync(new URL('../../../../../modules/app-update/android/build.gradle', import.meta.url), 'utf8')
  assert.match(gradle, /implementation 'com\.google\.android\.play:app-update:2\.1\.0'/)
  const pkg = readFileSync(new URL('../../../../../package.json', import.meta.url), 'utf8')
  assert.doesNotMatch(pkg, /play:app-update|app-update/)
})
