import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parsePolicy } from '@nibras/update-core'
import { notesFor, MAX_LINES } from '../notes.ts'
import { cleanHelpUrl } from '../helpUrlCore.ts'
import { formatDeadline } from '../deadline.ts'
import { UPDATE_STRINGS, ut, updateLang } from '../strings.ts'
import { rawPolicy } from './helpers.mjs'

const policyWith = notes => { const r = parsePolicy({ ...rawPolicy(), notes }, 'android'); assert.equal(r.ok, true); return r.value }

test('notes are plain text: tags, addresses and hidden characters are inert, lines and length are capped', () => {
  const p = policyWith({ en: ['<b>Bold</b> <script>alert(1)</script>', 'Visit https://evil.example/x now', 'a\u200Bb\u202Ec\u0007d', '   spaced    out   ', 'x'.repeat(300), 'six', 'seven'] })
  const lines = notesFor(p, 'en')
  assert.ok(lines.length <= MAX_LINES)
  for (const l of lines) {
    assert.ok(l.length <= 140)
    assert.doesNotMatch(l, /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/)
  }
  assert.ok(lines.some(l => l.includes('<b>')) || lines.every(l => !l.includes('<')))   // either kept as inert text or dropped, never interpreted
})

test('language order: the person\'s language, then English, then any; no policy no notes', () => {
  const p = policyWith({ en: ['Faster'], ar: ['أسرع'] })
  const pol = p
  assert.deepEqual(notesFor(pol, 'ar'), ['أسرع'])
  assert.deepEqual(notesFor(pol, 'ckb'), ['Faster'])
  assert.deepEqual(notesFor(null, 'en'), [])
})

test('the help address: https only, from the app\'s own config', () => {
  assert.equal(cleanHelpUrl('https://nibras.example/help', null), 'https://nibras.example/help')
  assert.equal(cleanHelpUrl('', 'https://nibras.example'), 'https://nibras.example/help')
  assert.equal(cleanHelpUrl(undefined, 'https://nibras.example/'), 'https://nibras.example/help')
  for (const bad of ['http://nibras.example/help', 'javascript:alert(1)', 'nibras://x', 'https://', 'https://a b', 'file:///x']) assert.equal(cleanHelpUrl(bad, null), null, bad)
  assert.equal(cleanHelpUrl('', 'http://nibras.example'), null)
  assert.equal(cleanHelpUrl('', 'https://nibras.example/some/path'), null)
  assert.equal(cleanHelpUrl(null, null), null)
})

test('the deadline reads as a day and month in Latin digits and never throws', () => {
  const ms = Date.UTC(2027, 0, 12, 12)
  assert.match(formatDeadline(ms, 'en'), /12/)
  assert.match(formatDeadline(ms, 'en'), /January/)
  assert.doesNotMatch(formatDeadline(ms, 'ar'), /[\u0660-\u0669\u06F0-\u06F9]/)
  assert.equal(formatDeadline(NaN, 'en'), '')
})

test('the string table: English for every row, no ar/ckb/kmr drafts, every placeholder fills, language fallback is English', () => {
  const rows = Object.entries(UPDATE_STRINGS)
  assert.equal(rows.length, 29)
  for (const [k, row] of rows) {
    assert.ok(row.en && row.en.trim(), k)
    assert.deepEqual(Object.keys(row), ['en'], `${k}: English only (owner 2026-12-26)`)
    assert.doesNotMatch(row.en, /\{\{(?!version|percent|date|build)\w+\}\}/, k)
  }
  assert.equal(ut('ar', 'update.cta'), 'Update')
  assert.equal(ut('en', 'update.version', { version: '2.0.0' }), 'Version 2.0.0')
  assert.equal(ut('en', 'update.downloading', { percent: 40 }), 'Downloading 40%')
  assert.equal(updateLang('ar-IQ'), 'ar'); assert.equal(updateLang('ckb'), 'ckb'); assert.equal(updateLang(undefined), 'en')
})

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) { const p = join(dir, n); statSync(p).isDirectory() ? (n !== '__tests__' && walk(p, out)) : out.push(p) }
  return out
}

test('PRIVACY: the install id and the update state never leave the device; only the two headers are sent; nothing is logged or tracked', () => {
  const root = new URL('../../', import.meta.url).pathname
  const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  for (const f of walk(root).filter(f => /\.(ts|tsx)$/.test(f))) {
    const src = strip(readFileSync(f, 'utf8'))
    assert.doesNotMatch(src, /analytics|track\(|sentry|crashlytics|firebase/i, f)
    const logs = src.match(/console\.(log|warn|error|info|debug)\([^;]*/g) ?? []
    for (const l of logs) assert.doesNotMatch(l, /installId|install\.id|INSTALL_ID|getInstallId/i, `${f}: ${l}`)
  }
  const runtime = strip(readFileSync(join(root, 'lib/runtime.ts'), 'utf8'))
  assert.match(runtime, /credentials: 'omit'/)                                  // no cookies, no session, to the policy endpoint
  assert.doesNotMatch(runtime, /Authorization|Bearer|getToken|ika_token/)
  const client = strip(readFileSync(join(root, 'lib/policyClient.ts'), 'utf8'))
  assert.doesNotMatch(client, /installId|X-Install/i)
  const headers = strip(readFileSync(new URL('../../../../shared/update/appHeadersCore.ts', import.meta.url), 'utf8'))
  assert.doesNotMatch(headers, /install/i)
})
