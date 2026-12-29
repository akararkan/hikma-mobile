/* BEFORE / AFTER comparison of two visual runs (docs/ui-audit/REPORT.md §11).
   node tests/visual/compare.mjs <out-dir> before after [before-t2 after-t2] */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const [, , OUT, ...tags] = process.argv
const load = tag => (existsSync(join(OUT, tag, 'results.json')) ? JSON.parse(readFileSync(join(OUT, tag, 'results.json'), 'utf8')) : [])
const pairs = []
for (let i = 0; i < tags.length; i += 2) pairs.push([tags[i], tags[i + 1]])

const KEYS = ['pageHScroll', 'offscreenCount', 'clippedTextCount', 'contrastCount', 'unnamedCount', 'smallCount', 'coveredCount', 'arabicTypeCount']
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const pct = (a, n) => (n ? `${a}/${n}` : '0/0')

function summarize(rows) {
  const ok = rows.filter(r => r.probe)
  const s = { runs: rows.length, errored: rows.length - ok.length, gateFail: ok.filter(r => r.gates?.length).length }
  for (const k of KEYS) s[k] = ok.filter(r => (k === 'pageHScroll' ? r.probe[k] : r.probe[k] > 0)).length
  s.pageErrors = ok.filter(r => r.problems.some(p => p.startsWith('pageerror'))).length
  s.failedAssets = ok.filter(r => r.problems.some(p => /requestfailed/.test(p) && !/localhost:8080/.test(p))).length
  s.misses = new Set(ok.flatMap(r => r.misses || []).map(m => m.replace(/\?.*$/, ''))).size
  const byRoute = {}
  for (const r of ok) (byRoute[r.route] ||= []).push(r)
  s.cls = Object.fromEntries(Object.entries(byRoute).map(([route, rs]) => [route, {
    median: median(rs.map(r => r.probe.cls)),
    max: Math.max(...rs.map(r => r.probe.cls)),
    rtlRowsDir: rs.filter(r => r.lang === 'ckb' || r.lang === 'ar').length,
  }]))
  s.byLang = {}
  for (const r of ok) { const l = r.lang; (s.byLang[l] ||= { runs: 0, gateFail: 0 }); s.byLang[l].runs++; if (r.gates?.length) s.byLang[l].gateFail++ }
  s.gateKinds = {}
  for (const r of ok) for (const g of r.gates || []) { const k = g.replace(/^\d+ /, 'N '); s.gateKinds[k] = (s.gateKinds[k] || 0) + 1 }
  return s
}

for (const [b, a] of pairs) {
  const B = summarize(load(b)), A = summarize(load(a))
  console.log(`\n## ${b} → ${a}`)
  console.log(`runs ${B.runs} → ${A.runs} · errored ${B.errored} → ${A.errored} · gate failures ${pct(B.gateFail, B.runs)} → ${pct(A.gateFail, A.runs)}`)
  for (const k of KEYS) console.log(`  runs with ${k.padEnd(18)} ${String(B[k]).padStart(4)} → ${String(A[k]).padStart(4)}`)
  console.log(`  runs with uncaught page error   ${B.pageErrors} → ${A.pageErrors}`)
  console.log(`  runs with failed first-party asset ${B.failedAssets} → ${A.failedAssets}`)
  console.log(`  distinct un-mocked API paths (fixture gaps, answered 404) ${B.misses} → ${A.misses}`)
  console.log('  gate kinds before:', JSON.stringify(B.gateKinds))
  console.log('  gate kinds after: ', JSON.stringify(A.gateKinds))
  console.log('  CLS median/max per route (before → after):')
  for (const route of Object.keys({ ...B.cls, ...A.cls })) {
    const x = B.cls[route], y = A.cls[route]
    console.log(`    ${route.padEnd(36)} ${x ? `${x.median}/${x.max}` : '-'} → ${y ? `${y.median}/${y.max}` : '-'}`)
  }
}
