/* Caption control (Instagram style): the excerpt/caption TEXT expands when it is cut and collapses on a second tap;
   there is no "See more" label anywhere. Renderer must be up (see run.mjs). Run: node tests/visual/caption-expand.mjs */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, newPage, sleep } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ME = JSON.parse(readFileSync(join(here, '../../src/mocks/http/data.json'), 'utf8')).me
const BASE = process.env.BASE || 'http://localhost:8090'
const seed = { appearance: { language: 'EN', theme: 'SYSTEM', fontSize: 'MEDIUM', interfaceScale: 1, reducedMotion: true }, accessibility: {} }
const preload = `(() => { try {
  const k = n => 'ika' + String.fromCharCode(92) + n;
  localStorage.setItem(k('ika_mock'), 'on'); localStorage.setItem(k('ika_mock_lang'), 'en');
  localStorage.setItem(k('ika_mock_settings'), ${JSON.stringify(JSON.stringify(seed))});
  localStorage.setItem(k('ika_prefs_cache'), ${JSON.stringify(JSON.stringify(seed))});
  localStorage.setItem(k('ika_token'), 'visual-test-token'); localStorage.setItem(k('ika_user'), ${JSON.stringify(JSON.stringify(ME))});
} catch (e) {} })()`

const { browser, close } = await launch({ port: 9303, noCors: true })
let failed = 0
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failed++ }
try {
  const page = await newPage(browser)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: preload })
  /* Mock mode serves fixtures in the app; anything else must NOT reach the real backend (a fake token there signs the
     visual user out). Answer it with a clean 404, like run.mjs does. */
  await page.send('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost:8080/*' }] })
  page.on(ev => {
    if (ev.method !== 'Fetch.requestPaused') return
    const asked = Object.entries(ev.params.request.headers || {}).find(([k]) => k.toLowerCase() === 'access-control-request-headers')?.[1]
    const responseHeaders = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: asked || 'authorization,content-type' }, { name: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }, { name: 'Content-Type', value: 'application/json' }]
    const preflight = ev.params.request.method === 'OPTIONS'
    page.send('Fetch.fulfillRequest', { requestId: ev.params.requestId, responseCode: preflight ? 204 : 404, responseHeaders, body: preflight ? '' : Buffer.from('{"code":"NOT_FOUND"}').toString('base64') }).catch(() => {})
  })
  await page.send('Page.navigate', { url: BASE + '/qna' })
  await sleep(6000)

  /* The first cut excerpt: a 2-line clamped text whose scrollHeight exceeds its clientHeight. */
  const pick = `(() => {
    const els = [...document.querySelectorAll('[dir]')].filter(e => {
      const cs = getComputedStyle(e)
      return (cs.webkitLineClamp === '2' || cs.getPropertyValue('-webkit-line-clamp') === '2') && e.scrollHeight > e.clientHeight + 2 && e.textContent.length > 60
    })
    window.__cap = els[0] || null
    return els.length
  })()`
  const n = await page.evaluate(pick)
  ok(n > 0, `found ${n} cut (clamped to 2 lines) excerpts`)
  const h0 = await page.evaluate('window.__cap ? window.__cap.getBoundingClientRect().height : 0')
  ok(await page.evaluate("document.body.innerText.includes('See more') === false"), 'no "See more" label anywhere on the page')
  await page.evaluate('window.__cap.click()')
  await sleep(600)
  const h1 = await page.evaluate('(window.__cap = window.__cap.isConnected ? window.__cap : null, window.__cap ? window.__cap.getBoundingClientRect().height : 0)')
  ok(h1 > h0 + 10, `tapping the text expands it (${Math.round(h0)}px → ${Math.round(h1)}px)`)
  await page.evaluate('window.__cap.click()')
  await sleep(600)
  const h2 = await page.evaluate('window.__cap ? window.__cap.getBoundingClientRect().height : 0')
  ok(Math.abs(h2 - h0) < 4, `tapping again collapses it (${Math.round(h2)}px)`)
  await page.close()
} finally { await close() }
process.exitCode = failed ? 1 : 0
