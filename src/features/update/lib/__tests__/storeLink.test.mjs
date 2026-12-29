import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { canBuildStoreLink, openStore } from '../storeLink.ts'
import { APPLE_APP_ID, appleAppId } from '../storeConfig.ts'

const ids = { appleId: '1234567890', androidPackage: 'com.ika.mobile' }
const opener = (fails = []) => { const urls = []; return { urls, open: async u => { urls.push(u); if (fails.includes(urls.length)) throw new Error('no') } } }

test('links are built from our own ids: itms-apps then https on iOS, market then https on Android', async () => {
  const a = opener(); assert.equal(await openStore('ios', ids, a), 'opened'); assert.deepEqual(a.urls, ['itms-apps://apps.apple.com/app/id1234567890'])
  const b = opener([1]); assert.equal(await openStore('ios', ids, b), 'fallback'); assert.deepEqual(b.urls, ['itms-apps://apps.apple.com/app/id1234567890', 'https://apps.apple.com/app/id1234567890'])
  const c = opener(); assert.equal(await openStore('android', ids, c), 'opened'); assert.deepEqual(c.urls, ['market://details?id=com.ika.mobile'])
  const d = opener([1]); assert.equal(await openStore('android', ids, d), 'fallback'); assert.equal(d.urls[1], 'https://play.google.com/store/apps/details?id=com.ika.mobile')
  const e = opener([1, 2]); assert.equal(await openStore('android', ids, e), 'failed')      // then the screen says "Could not open the store."
})

test('hostile or missing ids are refused and nothing is opened', async () => {
  for (const appleId of ['', '12345', '1234567890123', '123456a', 'https://evil.example', '123456; rm', ' 123456']) {
    const o = opener(); assert.equal(await openStore('ios', { ...ids, appleId }, o), 'unavailable', appleId); assert.equal(o.urls.length, 0)
    assert.equal(canBuildStoreLink('ios', { ...ids, appleId }), false)
  }
  for (const androidPackage of ['', 'nodots', 'com.ika.mobile?x=1', 'com..x', 'com.1x', 'a.b/c', 'com.' + 'x'.repeat(150)]) {
    const o = opener(); assert.equal(await openStore('android', { ...ids, androidPackage }, o), 'unavailable', androidPackage); assert.equal(o.urls.length, 0)
  }
  assert.equal(await openStore('web', ids, opener()), 'unavailable')
})

test('the Apple id is a placeholder in ONE config file (never invented): empty, so iOS has no store link yet', () => {
  assert.equal(APPLE_APP_ID, '')
  assert.equal(appleAppId(undefined), '')
  assert.equal(appleAppId('  1234567890 '), '1234567890')                    // the release pipeline may set it
  assert.equal(canBuildStoreLink('ios', { appleId: appleAppId(undefined), androidPackage: 'com.ika.mobile' }), false)
  const src = readFileSync(new URL('../storeConfig.ts', import.meta.url), 'utf8')
  assert.match(src, /TODO\(owner\)/)
})

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) { const p = join(dir, n); statSync(p).isDirectory() ? (n !== '__tests__' && walk(p, out)) : out.push(p) }
  return out
}

test('a store link is NEVER taken from the policy or any server answer: no policy field reaches a link, a URL opener or a WebView', () => {
  const root = new URL('../../', import.meta.url).pathname
  const files = walk(root).filter(f => /\.(ts|tsx)$/.test(f))
  assert.ok(files.length > 10)
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(src, /policy\.(storeUrl|url|link|href|appUrl)/, f)
    assert.doesNotMatch(src, /openURL\([^)]*policy/, f)
    assert.doesNotMatch(src, /react-native-webview|WebView|dangerouslySetInnerHTML|markdown/i, f)
    if (!/(runtime|ForceScreen|storeLink)\.tsx?$/.test(f)) assert.doesNotMatch(src, /openURL\(/, `${f}: only the runtime, the force screen's Help link and storeLink open anything`)
  }
  const force = readFileSync(join(root, 'components/ForceScreen.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.match(force, /helpUrl\(\)/)                                          // Help comes from the app's own config
  assert.doesNotMatch(force, /policy/)                                        // and the force screen never reads the policy at all
})

test('the old boot gate and About banner are gone: no UpdateGate, and nothing in the app opens a server-sent storeUrl', () => {
  const root = new URL('../../../../', import.meta.url).pathname          // src/
  const strip = x => x.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const all = []
  const walkAll = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== '__tests__' && n !== 'mocks') walkAll(p) } else if (/\.(ts|tsx|js)$/.test(n)) all.push(p) } }
  walkAll(root)
  for (const f of all) {
    const src = strip(readFileSync(f, 'utf8'))
    assert.doesNotMatch(src, /UpdateGate|UpdateWall|useUpdateVerdict/, f)
    assert.doesNotMatch(src, /\.storeUrl|storeUrl\s*[:=]/, f)
  }
})
