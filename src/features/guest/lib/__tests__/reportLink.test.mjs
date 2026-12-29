/* The public report form link (decision D7): the phone only OPENS the web form; it never calls the report endpoint. Run by `npm run test:guest`. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { reportFormUrl, reportPrefill, REPORT_FORM_PATH } from '../reportLink.ts'
import { GUEST_STRINGS, hasGuestKey } from '../strings.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const read = (f) => readFileSync(join(ROOT, f), 'utf8')
const O = 'https://nibras.example'

test('the form address: origin + /help/report, prefilled for post, reel, comment and profile', () => {
  assert.equal(REPORT_FORM_PATH, '/help/report')
  assert.equal(reportFormUrl(O), 'https://nibras.example/help/report')
  assert.equal(reportFormUrl(O + '/', null), 'https://nibras.example/help/report')
  assert.equal(reportFormUrl(O, { kind: 'post', id: 'abc-1' }), 'https://nibras.example/help/report?kind=post&id=abc-1')
  assert.equal(reportFormUrl(O, { kind: 'reel', id: 'r_9' }), 'https://nibras.example/help/report?kind=reel&id=r_9')
  assert.equal(reportFormUrl(O, { kind: 'comment', id: 'c1' }), 'https://nibras.example/help/report?kind=comment&id=c1')
  assert.equal(reportFormUrl(O, { kind: 'profile', id: 'aso.karim' }), 'https://nibras.example/help/report?kind=profile&id=aso.karim')
})

test('a hostile or unknown target is left out of the address (never repaired, never echoed)', () => {
  for (const t of [{ kind: 'post', id: '../x' }, { kind: 'post', id: 'a b' }, { kind: 'post', id: '<script>' }, { kind: 'post', id: 'x'.repeat(65) }, { kind: 'product', id: 'p1' }, { kind: 'post', id: 'a.b' }, { kind: 'profile', id: 'ali..x' }, { kind: 'post' }, { kind: 'post', id: 5 }, { kind: '__proto__', id: 'a' }]) {
    assert.equal(reportPrefill(t), null, JSON.stringify(t))
    assert.equal(reportFormUrl(O, t), 'https://nibras.example/help/report', JSON.stringify(t))
  }
})

test('an origin that is not https gives no address', () => {
  for (const o of ['', 'http://nibras.example', 'javascript:1', 'https://evil.test/path', 'https://a b', null, undefined, 7]) assert.equal(reportFormUrl(o), null, String(o))
})

test('the phone never calls the report endpoint: no source under src/ mentions public/reports', () => {
  const walk = (d) => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? (n === 'node_modules' || n === '__tests__' ? [] : walk(p)) : /\.(ts|tsx|js)$/.test(n) ? [p] : [] })
  const hits = walk(join(ROOT, 'src')).filter(f => /public\/reports/.test(readFileSync(f, 'utf8')))
  assert.deepEqual(hits, [])
})

test('Help opens the form through the link opener (system browser); the placeholder is gone', () => {
  const help = read('src/features/guest/screens/HelpScreen.tsx')
  assert.match(help, /openReportForm\(null, t\('help\.report\.open(Failed)?'\)\)|openReportForm\(null, t\('help\.report\.openFailed'\)\)/u)
  assert.match(help, /t\('help\.report\.open'\)/u)
  assert.ok(!/link will be added|not decided yet/u.test(help))
  const opener = read('src/features/guest/lib/openReportForm.ts')
  assert.match(opener, /import \* as Linking from '@\/shared\/device\/linking'/u)
  assert.match(opener, /Linking\.openURL\(url\)/u)
  assert.ok(!/fetch\(|XMLHttpRequest|api\./u.test(opener))
})

test('the report gate offers "Report without an account"; other gates do not; nothing opens by itself', () => {
  const host = read('src/features/guest/components/GuestGateHost.tsx')
  assert.match(host, /view\?\.action === 'report' \? reportPrefill\(view\.target\) : null/u)
  assert.match(host, /onReportWithout=\{reportTarget \? reportWithout : undefined\}/u)
  assert.match(host, /const reportWithout = React\.useCallback\(\(\) => \{[\s\S]*later\(\)[\s\S]*openReportForm\(target/u)
  const sheet = read('src/features/guest/components/GateSheet.tsx')
  assert.match(sheet, /onReportWithout \? \(/u)
  assert.match(sheet, /accessibilityRole="link" onPress=\{onReportWithout\}/u)
  assert.match(sheet, /<SquareCorners>/u)
  assert.equal((host.match(/openReportForm\(/gu) || []).length, 1, 'opened only from the link')
})

test('strings: the new keys exist, English text matches, and no placeholder wording is left', () => {
  for (const k of ['gate.reportAlt', 'help.report.open', 'help.report.openFailed', 'help.report.body']) assert.ok(hasGuestKey(k), k)
  assert.equal(GUEST_STRINGS['gate.reportAlt'].en, 'Report without an account')
  assert.ok(!/will be added here/u.test(GUEST_STRINGS['help.report.body'].en))
})
