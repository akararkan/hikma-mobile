/* Scanner tests. Every "secret" here is a made-up value built at run time, so this file never
   holds a string that looks like a real credential. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { scanText, scanDir, countsOf, compareToBaseline, RULES } from '../security-scan.mjs'

const rules = (path, text) => scanText(path, text).map((f) => f.rule)
const Q = '?'
const T = 'tok' + 'en'

test('TLS-1: a plain http URL in source is an error; local and namespace URLs are not', () => {
  assert.deepEqual(rules('src/a.ts', `const u = 'http://api.example.org/v1'`), ['TLS-1'])
  assert.deepEqual(rules('src/a.ts', `const u = 'http://localhost:8080'`), [])
  assert.deepEqual(rules('src/a.ts', `const u = 'http://127.0.0.1:8080'`), [])
  assert.deepEqual(rules('src/a.ts', `const u = 'http://10.0.2.2:8080'`), [])
  assert.deepEqual(rules('src/a.ts', `const ns = 'http://www.w3.org/2000/svg'`), [])
  assert.deepEqual(rules('src/a.ts', 'const u = `http://${host}/x`'), [])
  assert.deepEqual(rules('src/a.ts', `const u = 'https://api.example.org/v1'`), [])
})

test('TLS-2: Android cleartext in a manifest, a network config or the Expo config', () => {
  assert.deepEqual(rules('android/app/src/main/AndroidManifest.xml', '<application android:usesCleartextTraffic="true"/>'), ['TLS-2'])
  assert.deepEqual(rules('android/app/src/main/res/xml/network_security_config.xml', '<domain-config cleartextTrafficPermitted="true">'), ['TLS-2'])
  assert.deepEqual(rules('app.json', '{ "android": { "usesCleartextTraffic": true } }'), ['TLS-2'])
  assert.deepEqual(rules('app.json', '{ "android": { "usesCleartextTraffic": false } }'), [])
})

test('TLS-2: debug-only Android source sets are not release configuration', () => {
  assert.deepEqual(rules('android/app/src/debug/AndroidManifest.xml', '<application android:usesCleartextTraffic="true"/>'), [])
  assert.deepEqual(rules('android/app/src/debugOptimized/AndroidManifest.xml', '<application android:usesCleartextTraffic="true"/>'), [])
})

test('TLS-3 and TLS-5: global ATS off is an error, the media exception is a warning', () => {
  const plist = '<dict>\n<key>NSAllowsArbitraryLoads</key>\n  <true/>\n</dict>'
  assert.deepEqual(scanText('ios/App/Info.plist', plist).map((f) => [f.rule, f.severity, f.line]), [['TLS-3', 'error', 2]])
  assert.deepEqual(rules('app.json', '{ "NSAllowsArbitraryLoads": true }'), ['TLS-3'])
  assert.deepEqual(rules('app.json', '{ "NSAllowsArbitraryLoads": false }'), [])
  const media = scanText('app.json', '{ "NSAllowsArbitraryLoadsForMedia": true }')
  assert.deepEqual(media.map((f) => [f.rule, f.severity]), [['TLS-5', 'warn']])
})

test('TLS-4: switching certificate checks off', () => {
  assert.deepEqual(rules('src/a.js', 'https.request({ rejectUnauthorized: false })'), ['TLS-4'])
  assert.deepEqual(rules('src/a.js', 'https.request({ rejectUnauthorized: true })'), [])
})

test('URL-1: a credential interpolated or concatenated into a query string', () => {
  assert.deepEqual(rules('src/a.js', 'const url = `${base}/stream' + Q + T + '=${encodeURIComponent(t)}`'), ['URL-1'])
  assert.deepEqual(rules('src/a.js', "const url = base + '/stream" + Q + "access_token=' + t"), ['URL-1'])
  assert.deepEqual(rules('src/a.js', 'const url = `${base}/x?a=1&jwt=${j}`'), ['URL-1'])
  assert.deepEqual(rules('src/a.js', 'const url = `${base}/posts?page=${n}&size=${s}`'), [])
})

test('URL-2: a credential added as a URL parameter — but not a router path param', () => {
  assert.deepEqual(rules('src/a.js', `u.searchParams.set('${T}', t)`), ['URL-2'])
  assert.deepEqual(rules('src/a.js', `axios.get(url, { params: { ${T}: t } })`), ['URL-2'])
  assert.deepEqual(rules('src/a.tsx', `<Redirect href={{ pathname: '/join/[token]', params: { ${T}: t } }} />`), [])
  assert.deepEqual(rules('src/a.js', `u.searchParams.set('page', 2)`), [])
})

test('STORE-1: a token-like key in plain storage, as a literal or as a NAMED constant', () => {
  assert.deepEqual(rules('src/a.js', `localStorage.setItem('app_${T}', t)`), ['STORE-1'])
  assert.deepEqual(rules('src/a.js', `AsyncStorage.setItem('refresh_token', t)`), ['STORE-1'])
  assert.deepEqual(rules('src/a.js', `storage.setItem(TOKEN_KEY, t)`), ['STORE-1'])
  assert.deepEqual(rules('src/a.js', `storage.setItem(REFRESH_KEY, t)`), ['STORE-1'])
  assert.deepEqual(rules('src/a.js', `storage.setItem(DRAFT_KEY, text)`), [])
  assert.deepEqual(rules('src/a.js', `storage.setItem('theme', 'dark')`), [])
})

test('STORE-1: the Keychain/Keystore store is the right place, so it is not flagged', () => {
  assert.deepEqual(rules('src/a.js', `secureStorage.setItem(REFRESH_KEY, t)`), [])
  assert.deepEqual(rules('src/a.js', `SecureStore.setItem('refresh_token', t)`), [])
})

test('LOG-1 and ANALYTICS-1: secret-like names near a log line or an analytics call', () => {
  assert.deepEqual(rules('src/a.js', `console.log('got', ${T})`), ['LOG-1'])
  assert.deepEqual(rules('src/a.js', `console.warn('status', res.status)`), [])
  assert.deepEqual(rules('src/a.js', `analytics.track('login', { password })`), ['ANALYTICS-1'])
  assert.deepEqual(rules('src/a.js', `analytics.track('login', { method })`), [])
  assert.deepEqual(scanText('src/a.js', 'Sentry.init({ sendDefaultPii: true })').map((f) => [f.rule, f.severity]), [['ANALYTICS-2', 'warn']])
})

test('AUTH-1: a Bearer header built outside the HTTP core is a warning', () => {
  const line = 'headers: { Authorization: `Bearer ${t}` }'
  assert.deepEqual(scanText('src/features/x/services/up.js', line).map((f) => [f.rule, f.severity]), [['AUTH-1', 'warn']])
  assert.deepEqual(rules('src/shared/api/http.js', line), [])
  assert.deepEqual(rules('src/shared/net/streamAuth.ts', line), [])
})

test('LINK-1 and LINK-2: raw Linking use is a warning; an unverified https filter is an error', () => {
  assert.deepEqual(scanText('src/a.tsx', 'void Linking.openURL(url)').map((f) => [f.rule, f.severity]), [['LINK-1', 'warn']])
  const open = '<manifest>\n<intent-filter>\n<action android:name="android.intent.action.VIEW"/>\n<data android:scheme="https" android:host="example.org"/>\n</intent-filter>\n</manifest>'
  assert.deepEqual(scanText('android/app/src/main/AndroidManifest.xml', open).map((f) => [f.rule, f.line]), [['LINK-2', 2]])
  const verified = open.replace('<intent-filter>', '<intent-filter android:autoVerify="true">')
  assert.deepEqual(rules('android/app/src/main/AndroidManifest.xml', verified), [])
  const scheme = open.replace('android:scheme="https" android:host="example.org"', 'android:scheme="myapp"')
  assert.deepEqual(rules('android/app/src/main/AndroidManifest.xml', scheme), [])
})

test('KEY-1 and KEY-2: committed keys and JWTs, in any file kind — tests included for keys', () => {
  const pem = '-----BEGIN ' + 'PRIVATE KEY-----'
  assert.deepEqual(rules('src/a.ts', `const k = \`${pem}\``), ['KEY-1'])
  assert.deepEqual(rules('src/__tests__/a.test.ts', `const k = \`${pem}\``), ['KEY-1'])
  assert.deepEqual(rules('notes.xml', `<x>${'AKIA' + 'ABCDEFGHIJKLMNOP'}</x>`), ['KEY-1'])
  const jwt = ['eyJ' + 'a'.repeat(12), 'b'.repeat(14), 'c'.repeat(14)].join('.')
  assert.deepEqual(rules('src/a.ts', `const j = '${jwt}'`), ['KEY-2'])
  assert.deepEqual(rules('src/__tests__/a.test.ts', `const j = '${jwt}'`), [])
})

test('UPLOAD-1: a public object ACL is a warning', () => {
  assert.deepEqual(scanText('src/a.js', `s3.putObject({ ACL: 'public-read' })`).map((f) => [f.rule, f.severity]), [['UPLOAD-1', 'warn']])
})

test('tests, fixtures and tooling skip the code rules', () => {
  const line = `localStorage.setItem('app_${T}', t)`
  assert.deepEqual(rules('src/x/__tests__/a.test.mjs', line), [])
  assert.deepEqual(rules('tests/visual/smoke.mjs', line), [])
  assert.deepEqual(rules('scripts/tool.mjs', `console.log('design token', ${T})`), [])
  assert.deepEqual(rules('src/mocks/http/seed.js', line), [])
  assert.deepEqual(rules('vite.config.js', `const u = 'http://api.example.org'`), [])
})

test('an ignore marker needs a reason, and works on the line or the line above', () => {
  const bad = `storage.setItem(TOKEN_KEY, t)`
  assert.deepEqual(rules('src/a.js', `${bad} // security-scan-ignore: push token, allowed by the storage table`), [])
  assert.deepEqual(rules('src/a.js', `// security-scan-ignore: push token, allowed by the storage table\n${bad}`), [])
  assert.deepEqual(rules('src/a.js', `${bad} // security-scan-ignore:`), ['STORE-1'])
  assert.deepEqual(rules('src/a.js', `${bad} // security-scan-ignore`), ['STORE-1'])
  assert.deepEqual(rules('src/a.js', `// security-scan-ignore: reason\n\n${bad}`), ['STORE-1'])
})

test('a finding never carries the matched text', () => {
  const secret = 'eyJ' + 'z'.repeat(20) + '.' + 'y'.repeat(20) + '.' + 'x'.repeat(20)
  const [f] = scanText('src/a.ts', `const j = '${secret}'`)
  assert.equal(JSON.stringify(f).includes(secret), false)
  assert.deepEqual(Object.keys(f).sort(), ['check', 'file', 'line', 'message', 'rule', 'severity'])
})

test('the scanner does not scan itself, and every rule has a message and a severity', () => {
  assert.deepEqual(scanText('scripts/security-scan.mjs', `storage.setItem(TOKEN_KEY, t)`), [])
  for (const r of RULES) {
    assert.ok(r.message.length > 10, r.id)
    assert.ok(r.severity === 'error' || r.severity === 'warn', r.id)
    assert.ok(r.re || r.fn, r.id)
  }
  assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length)
})

test('scanDir: walks a tree, skips build folders, honours declared excludes and the .env rule', () => {
  const root = mkdtempSync(join(tmpdir(), 'nibras-scan-'))
  try {
    mkdirSync(join(root, 'src'), { recursive: true })
    mkdirSync(join(root, 'node_modules/pkg'), { recursive: true })
    mkdirSync(join(root, 'vendor-kit/src'), { recursive: true })
    writeFileSync(join(root, 'src/a.js'), `storage.setItem(TOKEN_KEY, t)\n`)
    writeFileSync(join(root, 'node_modules/pkg/a.js'), `storage.setItem(TOKEN_KEY, t)\n`)
    writeFileSync(join(root, 'vendor-kit/src/a.js'), `storage.setItem(TOKEN_KEY, t)\n`)
    writeFileSync(join(root, '.env'), 'X=1\n')
    writeFileSync(join(root, '.env.example'), 'X=\n')

    const tracked = scanDir(root, { gitTracks: () => true })
    assert.deepEqual(tracked.map((f) => `${f.rule} ${f.file}`).sort(), ['ENV-1 .env', 'STORE-1 src/a.js', 'STORE-1 vendor-kit/src/a.js'])

    const ignored = scanDir(root, { gitTracks: () => false, exclude: ['vendor-kit'] })
    assert.deepEqual(ignored.map((f) => `${f.rule} ${f.file}`), ['STORE-1 src/a.js'])

    /* Not a git tree: we can not tell, so the file is reported. */
    assert.equal(scanDir(root, { gitTracks: () => null }).some((f) => f.rule === 'ENV-1'), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('baseline: known findings pass, a new one fails, a fixed one must be removed', () => {
  const f = (rule, file, line) => ({ rule, file, line, severity: 'error', check: 'x', message: 'm' })
  const w = { rule: 'LINK-1', file: 'src/a.tsx', line: 1, severity: 'warn', check: 'x', message: 'm' }
  const found = [f('URL-1', 'src/a.js', 3), f('URL-1', 'src/a.js', 9), f('STORE-1', 'src/b.js', 1), w]
  assert.deepEqual(countsOf(found), { 'URL-1 src/a.js': 2, 'STORE-1 src/b.js': 1 })

  const same = compareToBaseline(found, { 'URL-1 src/a.js': 2, 'STORE-1 src/b.js': 1 })
  assert.deepEqual([same.fresh.length, same.stale.length], [0, 0])

  const added = compareToBaseline(found, { 'URL-1 src/a.js': 1, 'STORE-1 src/b.js': 1 })
  assert.deepEqual(added.fresh.map((x) => x.line), [9])

  const fixed = compareToBaseline(found, { 'URL-1 src/a.js': 2, 'STORE-1 src/b.js': 1, 'LOG-1 src/c.js': 1 })
  assert.equal(fixed.fresh.length, 0)
  assert.deepEqual(fixed.stale, ['LOG-1 src/c.js: baseline 1, found 0'])

  /* Warnings never enter the baseline and never fail. */
  assert.deepEqual(compareToBaseline([w], {}), { fresh: [], stale: [] })
})
