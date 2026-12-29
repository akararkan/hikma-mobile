import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { appHeaders } from '../appHeadersCore.ts'
import { setUpgradeHandler, reportUpgradeRequired } from '../upgradePort.ts'

test('only X-App-Version and X-App-Platform, and only for a clean version on iOS or Android', () => {
  assert.deepEqual(appHeaders('2.0.0', 'ios'), { 'X-App-Version': '2.0.0', 'X-App-Platform': 'ios' })
  assert.deepEqual(appHeaders('1.4', 'android'), { 'X-App-Version': '1.4', 'X-App-Platform': 'android' })
  assert.deepEqual(Object.keys(appHeaders('2.0.0', 'ios')).sort(), ['X-App-Platform', 'X-App-Version'])
  for (const v of ['0.0.0', '', '2.0.0-beta', '2.0.0 (412)', '2.0.0+412', 'v2', null, undefined, 2]) assert.deepEqual(appHeaders(v, 'ios'), {}, String(v))
  for (const os of ['web', 'windows', '', null]) assert.deepEqual(appHeaders('2.0.0', os), {})
})

test('the API client sends the two headers to our API only, and its 426 handling uses the app\'s own words', () => {
  const http = readFileSync(new URL('../../api/http.js', import.meta.url), 'utf8')
  assert.equal((http.match(/currentAppHeaders\(\)/g) || []).length >= 3, true)           // request, xhr, refresh
  assert.match(http, /if \(ours\) finalHeaders = \{ \.\.\.currentAppHeaders\(\), \.\.\.finalHeaders \}/)
  assert.match(http, /res\.status === 426 && ours/)
  assert.match(http, /err\.message = UPGRADE_COPY/)                                         // never the server's text
  assert.match(http, /reportUpgradeRequired\(/)
  assert.doesNotMatch(http, /X-Install|installId|install-id/i)
})

test('the upgrade port: a 426 that arrives before the host exists is delivered when it registers; odd versions are dropped', () => {
  const got = []
  setUpgradeHandler(null)
  reportUpgradeRequired('1.9.0')
  setUpgradeHandler(v => got.push(v))
  assert.deepEqual(got, ['1.9.0'])
  reportUpgradeRequired('<script>'); reportUpgradeRequired(undefined); reportUpgradeRequired({ x: 1 })
  assert.deepEqual(got, ['1.9.0', null, null, null])
  setUpgradeHandler(() => { throw new Error('host bug') })
  reportUpgradeRequired('2.0.0')                                                           // never breaks a request
  setUpgradeHandler(null)
})
