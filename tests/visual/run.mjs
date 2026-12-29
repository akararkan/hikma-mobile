/* =========================================================
   Visual-integrity runner — TEST ONLY (docs/ui-audit/REPORT.md).

   Renders the app through react-native-web in mock mode and,
   for every route × viewport × theme × language × text-scale
   combination, captures a screenshot and the probe results
   (overflow, clipping, contrast, names, target size, covered
   controls, Arabic-script typography, fonts, layout shift,
   console + network errors).

   Start the renderer first (web stubs + fixtures):
     NIBRAS_VISUAL_WEB=1 EXPO_PUBLIC_USE_MOCK=true npx expo start --web --port 8090
   Then:
     node tests/visual/run.mjs --tag before --out <dir> [--tier 1|2|smoke] [--only /path]
   Exit code 1 when a gate fails (see GATES), so it can run in CI.
   ========================================================= */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, newPage, sleep } from './cdp.mjs'
import { ROUTES, VIEWPORTS, MATRIX } from './matrix.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:8090')
const API_ORIGIN = arg('api', 'http://localhost:8080')
const TAG = arg('tag', 'run')
const OUT = arg('out', join(here, '.out'))
const TIER = arg('tier', '1')
const ONLY = arg('only', null)
const NOSHOT = process.argv.includes('--no-shots')
const COLD = process.argv.includes('--cold')
const PROBES = readFileSync(join(here, 'probes.js'), 'utf8')
const ME = JSON.parse(readFileSync(join(here, '../../src/mocks/http/data.json'), 'utf8')).me

const LANG = { en: 'EN', ar: 'AR', ckb: 'KU', kmr: 'EN' }       // kmr renders Latin UI; fixtures in ku
const FIXTURE_LANG = { en: 'en', ar: 'ar', ckb: 'ku', kmr: 'ku' }

function preload({ lang, theme, scale }) {
  const seed = { appearance: { language: LANG[lang], theme: 'SYSTEM', fontSize: scale === 'max' ? 'XLARGE' : 'MEDIUM', interfaceScale: scale === 'max' ? 1.4 : 1, reducedMotion: true }, accessibility: { largeText: scale === 'max' } }
  return `(() => {
    try {
      const k = n => 'ika' + String.fromCharCode(92) + n;   /* MMKV web keys are <id> + backslash + <key> */
      localStorage.setItem(k('ika_mock'), 'on');
      localStorage.setItem(k('ika_mock_lang'), ${JSON.stringify(FIXTURE_LANG[lang])});
      localStorage.setItem(k('ika_mock_settings'), ${JSON.stringify(JSON.stringify(seed))});
      /* A returning user: the account block is already cached, so the first
         frame is the steady state (pass --cold to measure a first launch). */
      ${COLD ? '' : `localStorage.setItem(k('ika_prefs_cache'), ${JSON.stringify(JSON.stringify(seed))});`}
      localStorage.setItem(k('ika_token'), 'visual-test-token');
      localStorage.setItem(k('ika_user'), ${JSON.stringify(JSON.stringify(ME))});
    } catch (e) {}
    window.__clsEntries = [];
    window.__clsSources = [];
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__clsEntries.push(e.value); for (const s of (e.sources || [])) { const n = s.node; if (n && n.nodeType === 1) window.__clsSources.push({ v: Math.round(e.value * 1e4) / 1e4, at: Math.round(e.startTime), node: (n.getAttribute('data-testid') || n.getAttribute('aria-label') || (n.textContent || '').trim().slice(0, 40)) + ' <' + n.tagName.toLowerCase() + '>', from: s.previousRect && [Math.round(s.previousRect.y), Math.round(s.previousRect.height)], to: s.currentRect && [Math.round(s.currentRect.y), Math.round(s.currentRect.height)] }) } } }).observe({ type: 'layout-shift', buffered: true }) } catch (e) {}
  })()`
}

async function settle(page, { quietMs = 900, maxMs = 15000 } = {}) {
  const start = Date.now()
  let lastActivity = Date.now()
  let inflight = 0
  const seen = new Set()
  const tick = () => {
    for (const ev of page.events) {
      if (seen.has(ev)) continue
      seen.add(ev)
      if (ev.method === 'Network.requestWillBeSent') { inflight++; lastActivity = Date.now() }
      if (ev.method === 'Network.loadingFinished' || ev.method === 'Network.loadingFailed') { inflight = Math.max(0, inflight - 1); lastActivity = Date.now() }
    }
  }
  while (Date.now() - start < maxMs) {
    tick()
    if (inflight === 0 && Date.now() - lastActivity > quietMs) break
    await sleep(100)
  }
  await page.evaluate('document.fonts.ready.then(() => true)')
  await sleep(400)
}

function problemsFrom(events) {
  const out = []
  const urls = new Map()
  for (const ev of events) if (ev.method === 'Network.requestWillBeSent') urls.set(ev.params.requestId, ev.params.request.url)
  for (const ev of events) {
    const p = ev.params || {}
    if (ev.method === 'Runtime.exceptionThrown') out.push('pageerror: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').split('\n')[0])
    if (ev.method === 'Runtime.consoleAPICalled' && p.type === 'error') out.push('console: ' + (p.args || []).map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300))
    if (ev.method === 'Network.loadingFailed' && !p.canceled) out.push('requestfailed: ' + (p.errorText || '') + ' ' + (urls.get(p.requestId) || p.requestId || ''))
    if (ev.method === 'Network.responseReceived' && p.response?.status >= 400) out.push(p.response.status + ' ' + p.response.url)
  }
  return out
}

async function runOne(browser, route, vp, combo) {
  const page = await newPage(browser)
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: vp.w < 900 })
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: vp.w < 900 })
    await page.send('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-color-scheme', value: combo.theme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ] })
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: preload(combo) })
    /* Anything the fixture does not cover would fall through to the real API.
       Answer it with a clean 404 instead (the app's own fallback/empty path),
       and record it as a fixture gap — never as a UI defect. */
    const misses = []
    await page.send('Fetch.enable', { patterns: [{ urlPattern: API_ORIGIN + '/*' }] })
    page.on(ev => {
      if (ev.method !== 'Fetch.requestPaused') return
      const u = ev.params.request.url
      /* `Access-Control-Allow-Headers: *` does NOT cover Authorization, so echo
         back exactly what the preflight asked for. */
      const asked = Object.entries(ev.params.request.headers || {}).find(([k]) => k.toLowerCase() === 'access-control-request-headers')?.[1]
      const cors = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: asked || 'authorization,content-type' }, { name: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }]
      if (ev.params.request.method === 'OPTIONS') {
        page.send('Fetch.fulfillRequest', { requestId: ev.params.requestId, responseCode: 204, responseHeaders: cors }).catch(() => {})
        return
      }
      misses.push(ev.params.request.method + ' ' + u.replace(API_ORIGIN, ''))
      const body = Buffer.from(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not mocked (visual test)' } })).toString('base64')
      page.send('Fetch.fulfillRequest', { requestId: ev.params.requestId, responseCode: 404, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, ...cors], body }).catch(() => {})
    })
    await page.send('Page.navigate', { url: BASE + route.path })
    await settle(page)
    const probe = await page.evaluate(PROBES)
    const problems = problemsFrom(page.events)
    let shot = null
    if (!NOSHOT) {
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      const dir = join(OUT, TAG, route.name)
      mkdirSync(dir, { recursive: true })
      shot = join(dir, `${vp.name}-${combo.theme}-${combo.lang}${combo.scale === 'max' ? '-maxtext' : ''}.png`)
      writeFileSync(shot, Buffer.from(data, 'base64'))
    }
    return { route: route.path, name: route.name, vp: vp.name, ...combo, probe, problems: problems.filter(p => !p.startsWith('404 ' + API_ORIGIN)), misses: [...new Set(misses)], shot }
  } finally { await page.close() }
}

/* Gates that fail the run (CI). Everything else is reported for review. */
const GATES = r => [
  r.probe.pageHScroll && 'page scrolls horizontally',
  r.probe.offscreenCount > 0 && `${r.probe.offscreenCount} element(s) escape the viewport`,
  r.probe.arabicTypeCount > 0 && `${r.probe.arabicTypeCount} Arabic-script typography violation(s)`,
  r.probe.unnamedCount > 0 && `${r.probe.unnamedCount} unnamed control(s)`,
  r.problems.some(p => p.startsWith('pageerror')) && 'uncaught page error',
].filter(Boolean)

const routes = ROUTES.filter(r => (ONLY ? r.path === ONLY : r.tier <= (/^\d+$/.test(TIER) ? Number(TIER) : 2)))
const combos = MATRIX[TIER] || MATRIX['1']
const { browser, close } = await launch({ port: Number(arg('port', '9303')), noCors: true })
const results = []
try {
  for (const route of routes) {
    for (const c of combos(route)) {
      const vp = VIEWPORTS[c.vp]
      try {
        const r = await runOne(browser, route, { name: c.vp, ...vp }, c)
        r.gates = GATES(r)
        results.push(r)
        process.stdout.write(`${r.gates.length ? '✗' : '✓'} ${route.path} ${c.vp} ${c.theme} ${c.lang}${c.scale === 'max' ? ' max' : ''}${r.gates.length ? '  ← ' + r.gates.join('; ') : ''}\n`)
      } catch (e) {
        results.push({ route: route.path, vp: c.vp, ...c, error: String(e.message || e) })
        process.stdout.write(`! ${route.path} ${c.vp} ${c.theme} ${c.lang}: ${e.message}\n`)
      }
    }
  }
} finally { await close() }
mkdirSync(join(OUT, TAG), { recursive: true })
writeFileSync(join(OUT, TAG, 'results.json'), JSON.stringify(results, null, 1))
const failed = results.filter(r => r.error || (r.gates && r.gates.length))
console.log(`\n${results.length} runs, ${failed.length} failing → ${join(OUT, TAG, 'results.json')}`)
process.exitCode = failed.length ? 1 : 0
