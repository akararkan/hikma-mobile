/* Nothing in the sign-up feature may log, print or analytics-track a phone number, a code, a birth date or a password. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')           // src/features/signup
const walk = (d) => readdirSync(d).flatMap(n => (statSync(join(d, n)).isDirectory() ? (n === '__tests__' ? [] : walk(join(d, n))) : [join(d, n)]))
const files = walk(ROOT).filter(f => /\.(ts|tsx)$/.test(f))
const code = (f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1')

test('the feature has source files to check', () => assert.ok(files.length >= 20))

test('no console, logger, analytics or alert call anywhere in the feature', () => {
  for (const f of files) {
    const src = code(f)
    assert.ok(!/\bconsole\s*\./.test(src), `${f}: console call`)
    assert.ok(!/\b(logger|netLog|logApiError|Sentry|analytics|track(Event)?|crashlytics)\b/i.test(src), `${f}: logging or analytics`)
    assert.ok(!/\bAlert\.alert\b/.test(src), `${f}: Alert`)
  }
})

test('the phone number, the code, the birth date and the password never reach plain storage', () => {
  for (const f of files) {
    const src = code(f)
    assert.ok(!/AsyncStorage|\bmmkv\b|localStorage|sessionStorage|(?<![A-Za-z])storage\.(set|get)Item/.test(src), `${f}: plain storage`)
  }
})

test('the only thing kept on the phone is the session id and the install id, in the keychain', () => {
  const vault = code(join(ROOT, 'state', 'vault.ts'))
  assert.match(vault, /secureStorage/)
  const resume = code(join(ROOT, 'lib', 'resume.ts'))
  const keys = [...resume.matchAll(/const \w+_KEY = '([^']+)'/g)].map(m => m[1]).sort()
  assert.deepEqual(keys, ['nibras.signup.install', 'nibras.signup.session'])
})

test('no colour literal and no left/right layout in the feature (theme tokens, start/end only)', () => {
  for (const f of files.filter(x => x.endsWith('.tsx'))) {
    const src = code(f)
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), `${f}: hex colour`)
    assert.ok(!/\brgba?\(/.test(src), `${f}: rgb colour`)
    assert.ok(!/(margin|padding|border)(Left|Right)\b|textAlign:\s*['"](left|right)['"]|\b(left|right):\s*\d|row-reverse|letterSpacing/.test(src), `${f}: physical side or letter spacing`)
  }
})
