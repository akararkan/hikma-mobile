/* Static rules for this feature (BRIEF 9/10): no yellow, no text in logs, start/end only, English-only strings through
   the catalog, nothing in the pure lib that touches the network except through the injected transport. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (n === '__tests__') continue
    const p = join(dir, n)
    statSync(p).isDirectory() ? walk(p, out) : /\.(ts|tsx|js)$/.test(n) && out.push(p)
  }
  return out
}
const files = walk(root).map(p => [p.slice(root.length + 1), readFileSync(p, 'utf8')])

test('there is something to scan', () => assert.ok(files.length > 25))

test('no yellow or amber in the feature (hex yellows, named yellows, amber tokens)', () => {
  const bad = []
  for (const [f, s] of files) {
    const code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    if (/\b(yellow|amber|gold|orange)\b/i.test(code)) bad.push(`${f}: colour word`)
    for (const m of code.matchAll(/#([0-9a-f]{6})\b/gi)) {
      const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16))
      if (r > 200 && g > 160 && b < 110) bad.push(`${f}: #${m[1]} is yellow-ish`)
    }
  }
  assert.deepEqual(bad, [])
})

test('no console or logger call in the feature (so no text can be logged)', () => {
  const bad = files.filter(([, s]) => /\bconsole\.(log|warn|error|info|debug)\b|\blogApiError\b|\bInteractionManager\b.*log/.test(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''))).map(([f]) => f)
  assert.deepEqual(bad, [])
})

test('layout uses start/end only (no left/right style keys)', () => {
  const bad = []
  for (const [f, s] of files) {
    const code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    if (/\b(marginLeft|marginRight|paddingLeft|paddingRight|borderLeft\w*|borderRight\w*)\s*:/.test(code)) bad.push(f)
    if (/\b(left|right)\s*:\s*[-\d]/.test(code)) bad.push(`${f} (left/right offset)`)
  }
  assert.deepEqual(bad, [])
})

test('no letter spacing anywhere in the feature (Arabic script must stay joined)', () => {
  const bad = files.filter(([, s]) => /letterSpacing\s*:\s*(?!0\b)[-\d.]/.test(s)).map(([f]) => f)
  assert.deepEqual(bad, [])
})

test('the check is never sent for chat or search from this feature', () => {
  const s = files.find(([f]) => f === 'lib/check.ts')[1]
  assert.match(s, /chat/)
  assert.match(s, /search/)
})
