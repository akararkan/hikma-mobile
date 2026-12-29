/* =========================================================
   Architecture gate — enforces the layer rules in
   docs/ARCHITECTURE.md so the structure cannot erode.

   Layers (arrows point at what a layer MAY depend on):

     src/app            routes: thin re-exports of screens + layouts
        ↓
     features/<f>/screens, components      presentation
        ↓
     features/<f>/hooks, services          feature state + use cases
        ↓
     features/<f>/types + shared/api/registry   contracts & gateways
        ↑ implemented by
     shared/{api,storage,realtime,push,device,platform}  infrastructure drivers
     composition/                        the only place that wires them

   Rules (each violation names its rule):

     R1  shared/**           must not import features, app, composition, mocks
     R2  features/**         must not import app, composition, mocks
     R3  services/ and types/ are UI-free: no import of components/, screens/
     R4  no feature imports another feature's screens/ (routes own screens)
     R5  src/app route files only re-export a screen (layouts excepted)
     R6  native `expo-*` data/device modules are imported through
         shared/device, never directly (UI primitives are exempt)
     R7  a feature's HTTP implementation (services/<api>.js) is imported only
         by its own feature, the composition root, or src/mocks — everyone
         else goes through the typed gateway (`api.*`) or the feature's
         public index

   Debt: violations that predate the gate live in
   scripts/architecture-baseline.json. The gate fails on any NEW violation,
   and on baseline entries that no longer occur (so the list only shrinks).

     node scripts/check-architecture.mjs                 check
     node scripts/check-architecture.mjs --update-baseline   rewrite baseline
   ========================================================= */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative, sep, dirname, posix } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SRC = join(ROOT, 'src')
const BASELINE = join(ROOT, 'scripts/architecture-baseline.json')

/* Expo modules that are UI primitives or app-shell concerns, not data/device
   APIs. Everything else under `expo-*` must come through shared/device. */
const EXPO_EXEMPT = new Set([
  'expo-router', 'expo-image', 'expo-linear-gradient', 'expo-video', 'expo-status-bar',
  'expo-splash-screen', 'expo-system-ui', 'expo-font', 'expo-modules-core', 'expo-asset',
  'expo-dev-client', 'expo-build-properties', 'expo-symbols',
])

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    statSync(full).isDirectory() ? walk(full, out) : out.push(full)
  }
  return out
}
const rel = p => relative(SRC, p).split(sep).join('/')

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)(['"])((?:\.{1,2}\/|@\/|expo-)[^'"\n]*)\1/g

const EXTS = ['', '.ts', '.tsx', '.js', '.jsx', '.d.ts', '.json', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']
const files = walk(SRC).filter(f => /\.(tsx?|jsx?)$/.test(f))
const fileSet = new Set(files.map(rel))

function resolveSpec(fromRel, spec) {
  let base
  if (spec.startsWith('@/')) base = spec.slice(2)
  else if (spec.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(fromRel), spec))
  else return { external: spec }
  for (const e of EXTS) if (fileSet.has(base + e)) return { file: base + e }
  return { unresolved: base }
}

const layerOf = r => {
  if (r.startsWith('app/')) return { layer: 'app' }
  if (r.startsWith('composition/')) return { layer: 'composition' }
  if (r.startsWith('mocks/')) return { layer: 'mocks' }
  if (r.startsWith('shared/')) return { layer: 'shared' }
  const m = r.match(/^features\/([^/]+)\/([^/]+)\//)
  if (m) return { layer: 'feature', feature: m[1], sub: m[2] }
  const m2 = r.match(/^features\/([^/]+)\/[^/]+$/)
  if (m2) return { layer: 'feature', feature: m2[1], sub: '' }
  return { layer: 'other' }
}

const driverCache = new Map()
const isDriver = f => {
  if (!driverCache.has(f)) {
    driverCache.set(f, /from\s*'@\/shared\/api\/http(?:\.js)?'/.test(readFileSync(join(SRC, f), 'utf8')))
  }
  return driverCache.get(f)
}

const violations = new Set()
const add = (rule, from, spec) => violations.add(`${rule} ${from} -> ${spec}`)

for (const file of files) {
  const from = rel(file)
  const L = layerOf(from)
  /* Comments mention paths; blank them so they cannot be mistaken for imports. */
  const text = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length))

  /* R5 — a route file is a re-export, nothing more. */
  if (L.layer === 'app') {
    const base = from.split('/').pop()
    const isLayout = base.startsWith('_layout') || base.startsWith('+')
    if (!isLayout) {
      const body = text.replace(/\s+/g, ' ').trim()
      if (!/^export \{[^}]*\} from '@\/features\/[a-z]+\/screens\/[A-Za-z0-9]+'$/.test(body)) {
        add('R5', from, '(route file is not a pure screen re-export)')
      }
    }
  }

  let m
  IMPORT_RE.lastIndex = 0
  while ((m = IMPORT_RE.exec(text))) {
    const spec = m[2]
    const got = resolveSpec(from, spec)

    if (got.external) {
      const pkg = spec.split('/')[0]
      if (spec.startsWith('expo-') && !EXPO_EXEMPT.has(pkg) && !from.startsWith('shared/device/')) {
        add('R6', from, spec)
      }
      continue
    }
    if (!got.file) continue
    const T = layerOf(got.file)

    if (L.layer === 'shared' && ['feature', 'app', 'composition', 'mocks'].includes(T.layer)) add('R1', from, got.file)
    if (L.layer === 'feature' && ['app', 'composition', 'mocks'].includes(T.layer)) add('R2', from, got.file)

    if (L.layer === 'feature' && ['services', 'types'].includes(L.sub) && T.layer === 'feature'
        && ['components', 'screens'].includes(T.sub)) add('R3', from, got.file)

    if (L.layer === 'feature' && T.layer === 'feature' && T.feature !== L.feature && T.sub === 'screens') add('R4', from, got.file)

    /* R7 — an HTTP driver module: a features/<f>/services/<x>.js that talks to
       shared/api/http. Pure helper modules (labels, mappers) are not drivers. */
    if (T.layer === 'feature' && T.sub === 'services' && /\.jsx?$/.test(got.file)
        && !/\/(index|mock|useCases)\.(js|ts)$/.test(got.file) && isDriver(got.file)) {
      const outsider = L.layer === 'feature' ? L.feature !== T.feature
        : L.layer === 'shared' || L.layer === 'app'
      if (outsider) add('R7', from, got.file)
    }
  }
}

const current = [...violations].sort()

if (process.argv.includes('--update-baseline')) {
  writeFileSync(BASELINE, JSON.stringify(current, null, 1) + '\n')
  console.log(`architecture baseline written: ${current.length} known violations`)
  process.exit(0)
}

const baseline = new Set(existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : [])
const fresh = current.filter(v => !baseline.has(v))
const fixed = [...baseline].filter(v => !violations.has(v))

const byRule = {}
for (const v of current) byRule[v.split(' ')[0]] = (byRule[v.split(' ')[0]] || 0) + 1
console.log(`architecture: ${files.length} files checked · known debt ${JSON.stringify(byRule)}`)

let bad = false
if (fresh.length) {
  bad = true
  console.error(`\n${fresh.length} NEW architecture violation(s):`)
  for (const v of fresh.slice(0, 60)) console.error('  ✗ ' + v)
  if (fresh.length > 60) console.error(`  … and ${fresh.length - 60} more`)
}
if (fixed.length) {
  bad = true
  console.error(`\n${fixed.length} baseline entr${fixed.length === 1 ? 'y is' : 'ies are'} fixed — shrink the list:`)
  console.error('  node scripts/check-architecture.mjs --update-baseline')
}
if (bad) process.exit(1)
console.log('architecture: OK')
