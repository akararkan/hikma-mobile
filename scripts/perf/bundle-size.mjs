#!/usr/bin/env node
/* Bundle-size budget (docs/perf/CHECKLIST.md, spec §14).

   Usage
     npm run perf:bundle                         export Android, measure, compare to the budget
     node scripts/perf/bundle-size.mjs --dir D   measure an existing `expo export` folder D
     node scripts/perf/bundle-size.mjs --write   (re)write the budget from this measurement
                                                 (+ headroom) — do it deliberately, in its own PR

   Measured: the Hermes bytecode bundle (the .hbc that actually ships) and the total size of
   the exported assets. Exit 1 when either is over budget, so a CI step can gate on it.
   The export runs in a temp folder; nothing is written into the repo except with --write. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const BUDGET_FILE = join(here, 'bundle-budget.json')
const HEADROOM = 0.03   // a budget is a ceiling just above today, not a target to grow into

const args = process.argv.slice(2)
const flag = (n) => args.includes(`--${n}`)
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }

function walk(dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p)); else out.push(p)
  }
  return out
}

let dir = opt('dir')
if (!dir) {
  dir = mkdtempSync(join(tmpdir(), 'nibras-bundle-'))
  console.log(`exporting Android bundle to ${dir} ...`)
  execFileSync('npx', ['expo', 'export', '--platform', 'android', '--output-dir', dir], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, NODE_ENV: 'production' },
  })
}
if (!existsSync(dir)) { console.error(`no such folder: ${dir}`); process.exit(2) }

const files = walk(dir)
const hbc = files.filter(f => f.endsWith('.hbc'))
if (hbc.length === 0) { console.error('no .hbc bundle found — is Hermes off, or did the export fail?'); process.exit(2) }
const hbcBytes = hbc.reduce((n, f) => n + statSync(f).size, 0)
const assetsBytes = files.filter(f => f.includes('/assets/')).reduce((n, f) => n + statSync(f).size, 0)

let modules
const map = files.find(f => f.endsWith('.hbc.map'))
if (map) { try { modules = JSON.parse(readFileSync(map, 'utf8')).sources.length } catch { /* optional */ } }

const mib = (b) => (b / 1048576).toFixed(2) + ' MiB'
console.log(`hermes bundle: ${hbcBytes} bytes (${mib(hbcBytes)})${modules ? `, ${modules} modules` : ''}`)
console.log(`assets:        ${assetsBytes} bytes (${mib(assetsBytes)})`)

if (flag('write')) {
  const budget = {
    note: 'Ceilings for `npm run perf:bundle`: today\'s measurement + 3%. Raise only deliberately, with a reason in the PR.',
    measuredAt: new Date().toISOString().slice(0, 10),
    measured: { hbcBytes, assetsBytes, modules: modules ?? null },
    hbcBytes: Math.ceil(hbcBytes * (1 + HEADROOM)),
    assetsBytes: Math.ceil(assetsBytes * (1 + HEADROOM)),
  }
  writeFileSync(BUDGET_FILE, JSON.stringify(budget, null, 2) + '\n')
  console.log(`budget written to ${BUDGET_FILE}`)
  process.exit(0)
}

if (!existsSync(BUDGET_FILE)) { console.error('no budget file: run with --write once'); process.exit(2) }
const budget = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
let failed = false
for (const [key, got] of [['hbcBytes', hbcBytes], ['assetsBytes', assetsBytes]]) {
  const max = budget[key]
  const ok = got <= max
  if (!ok) failed = true
  console.log(`${ok ? 'ok  ' : 'OVER'} ${key}: ${got} / budget ${max} (${((got / max) * 100).toFixed(1)}%)`)
}
process.exit(failed ? 1 : 0)
