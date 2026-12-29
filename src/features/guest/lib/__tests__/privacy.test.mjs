/* What guest mode must never do (docs/guest/BRIEF.md 8, 9): log, track, store the wrong way, send counters, or look wrong.
   Source scans over the guest feature and the shared guest files. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const walk = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n)
  if (statSync(p).isDirectory()) return n === '__tests__' ? [] : walk(p)
  return /\.(ts|tsx|js)$/.test(n) && !n.endsWith('.d.ts') ? [p] : []
})
const guestFiles = walk(join(root, 'src/features/guest'))
const sharedGuest = ['src/shared/session/gatePort.ts', 'src/shared/session/gatePortCore.ts', 'src/shared/session/guestMode.ts', 'src/shared/session/guestBranch.tsx', 'src/shared/api/anon.ts', 'src/shared/navigation/lastTab.ts'].map(f => join(root, f))
const all = [...guestFiles, ...sharedGuest]
const read = f => readFileSync(f, 'utf8')
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1')   // comments may say "never logs"
const rel = f => relative(root, f)

test('the guest files are found', () => { assert.ok(guestFiles.length > 25, `${guestFiles.length} files`) })

test('nothing in guest mode logs: no console, no logger, no analytics, no telemetry call', () => {
  for (const f of all) {
    const c = code(f)
    assert.ok(!/\bconsole\s*\./.test(c), `${rel(f)} uses console`)
    assert.ok(!/\b(netLog|logApiError|logger|analytics|telemetry|reelTelemetry|Sentry|crashlytics)\b/i.test(c), `${rel(f)} logs or tracks`)
    assert.ok(!/\btrack\(|\bcapture\(|\breport\(/.test(c), `${rel(f)} sends an event`)
  }
})

test('the only file of the guest feature that talks to the network layer is services/guestApi.js (and it only sends GETs)', () => {
  const importers = guestFiles.filter(f => /from '@\/shared\/api\/http(\.js)?'/.test(read(f)))
  assert.deepEqual(importers.map(rel), ['src/features/guest/services/guestApi.js'])
  const api = code(join(root, 'src/features/guest/services/guestApi.js'))
  assert.ok(/anon:\s*true/.test(api))
  for (const verb of ['http.post', 'http.put', 'http.patch', 'http.del', 'http.delete', 'request(']) assert.ok(!api.includes(verb), verb)
  assert.ok(!/Authorization|getToken/.test(api))
})

test('the device counters are never part of any request: no store is imported by the client, and no query key names them', () => {
  const client = code(join(root, 'src/features/guest/services/guestClient.ts'))
  assert.ok(!/nudgeStore|watchStore|intentStore|deviceStores|localStorage|storage/.test(client))
  for (const w of ['viewedToday', 'sinceNudge', 'dismissals', 'lastNudgeAt', 'watchedMs', 'events']) assert.ok(!client.includes(w), w)
})

test('storage: plain (MMKV) keys carry no sensitive word; the guest id and the intent are in the keychain', () => {
  const dev = code(join(root, 'src/features/guest/lib/deviceStores.ts'))
  const keys = [...read(join(root, 'src/features/guest/lib/deviceStores.ts')).matchAll(/const \w+_KEY = '([^']+)'/g)].map(m => m[1])
  for (const f of ['guestId.ts', 'intentStore.ts', 'nudgeStore.ts', 'watchStore.ts']) keys.push(...[...read(join(root, 'src/features/guest/lib', f)).matchAll(/const \w+_KEY = '([^']+)'/g)].map(m => m[1]))
  assert.ok(keys.length >= 5, keys.join())
  for (const k of keys) {
    assert.ok(k.startsWith('nibras.guest.'), k)
    if (/\.(nudge|watch|theme)$/.test(k)) assert.ok(!/session|token|auth|otp|secret|password|passcode|credential|jwt|bearer/i.test(k), k)
  }
  assert.ok(/secureStorage/.test(dev), 'the id and the intent use the keychain')
  assert.ok(/Crypto\.getRandomBytes|getRandomBytes/.test(dev), 'the id comes from a secure random source')
})

test('the guest id is never shown, logged or put in a URL: it appears only in the X-Guest-Id header code', () => {
  for (const f of all.filter(f => !/guestId\.ts$|deviceStores\.ts$|anon\.ts$|guestApi\.js$/.test(f))) {
    assert.ok(!/guestIdStore|X-Guest-Id|guestId/.test(code(f)), `${rel(f)} touches the guest id`)
  }
})

test('no IP address is read or written anywhere in the app code of guest mode', () => {
  for (const f of all) assert.ok(!/\b(ipAddress|clientIp|remoteAddr|x-forwarded-for|getIp)\b/i.test(code(f)), rel(f))
})

test('look: no hard-coded colour, no physical left/right, nothing yellow', () => {
  for (const f of all) {
    const c = code(f)
    assert.ok(!/#[0-9A-Fa-f]{3,8}\b/.test(c), `${rel(f)} has a hex colour`)
    assert.ok(!/\brgba?\(/.test(c), `${rel(f)} has an rgb colour`)
    assert.ok(!/\b(margin|padding|border)(Left|Right)\b|\b(left|right)\s*:\s*[\d-]|textAlign:\s*'(left|right)'/.test(c), `${rel(f)} uses left/right`)
    assert.ok(!/yellow|amber|gold/i.test(c), `${rel(f)} mentions a yellow`)
  }
})

test('square: guest components draw no pill or circle of their own', () => {
  for (const f of guestFiles.filter(f => /\/(components|views)\//.test(f))) {
    const c = code(f)
    assert.ok(!/borderRadius:\s*(9999|999|\d{2,})\b/.test(c), `${rel(f)} rounds a corner`)
    assert.ok(!/shape\.pill|radius\.pill|radius\.full/.test(c), rel(f))
  }
})

test('the gate never navigates to sign-in by itself: only the two buttons do, after the intent is stored', () => {
  const host = code(join(root, 'src/features/guest/components/GuestGateHost.tsx'))
  assert.ok(/persist\(\)[\s\S]{0,80}\/\(auth\)\/sign-up/.test(host))
  assert.ok(/persist\(\)[\s\S]{0,80}\/\(auth\)\/sign-in/.test(host))
  for (const f of guestFiles.filter(f => !/GuestGateHost|HelpScreen/.test(f))) assert.ok(!/\(auth\)\/sign-(in|up)/.test(code(f)), `${rel(f)} redirects to sign-in`)
})
