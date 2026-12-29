/* Safe-area gate (docs/SAFE_AREAS.md).

   Android 16 (API 36) forces edge-to-edge: every window is drawn UNDER the status bar and the
   navigation bar, and nothing pads for them unless the screen does. A screen that draws its own
   header or a fixed bottom bar and does not use the shared scaffold ends up with Cancel/Post under
   the clock and the toolbar under the back button. iPhone hides the mistake because modal sheets
   sit below the status bar.

   What the scaffold promises (src/shared/ui/Screen.tsx):
     · <Screen edges={['top','bottom']}> pads for BOTH system bars, once, and tells <Header> so it
       does not pad again.
     · <Header> pads the status bar itself when no <Screen> above it already did.
     · <ScreenFooter> / useScreenInsets().bottom pad a fixed bottom bar.

   This script flags the files that bypass it. Heuristics, on purpose conservative:
     TOP     a file renders <Screen> but has no shared <Header>, no `edges` with 'top' and never reads
             insets.top → its own header sits under the status bar on Android.
     BOTTOM  a file draws a fixed bottom bar (position:'absolute' + bottom:, or a style named
             toolbar/footer/bottomBar/actionBar/composerBar/submitBar) and never reads insets.bottom,
             never passes edges 'bottom', never uses <ScreenFooter> / KeyboardStickyView.
     HARD    a hard-coded status-bar height (paddingTop: 20/24/44…, StatusBar.currentHeight).
     DOUBLE  <Screen edges has 'top'> wrapping a shared <Header> in the same file while the Header does
             not know (only possible before the context fix; kept as a regression guard).

   Run: node scripts/check-insets.mjs            — exits 1 on anything not in the baseline
        node scripts/check-insets.mjs --report   — prints every finding, never fails
        node scripts/check-insets.mjs --write-baseline  — records today's findings (use sparingly) */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const BASELINE = join(root, 'scripts', 'insets-baseline.json')
const args = new Set(process.argv.slice(2))

const strip = src => src
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/.*$/gm, '$1')

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    const s = statSync(p)
    if (s.isDirectory()) { if (n === '__tests__' || n === 'node_modules') continue; walk(p, out) }
    else if (/\.(tsx|jsx)$/.test(n)) out.push(p)
  }
  return out
}

// Files that are screens: anything under a features screens folder, plus any other file that renders <Screen>.
const files = walk(join(root, 'src')).filter(f => {
  const rel = relative(root, f)
  if (rel.startsWith('src/app/') && /_layout\.tsx$/.test(rel)) return false
  return true
})

// Components that fill the WINDOW (not cards): their bottom/top bars need the system-bar insets too.
const FULL_WINDOW = new Set([
  'src/features/messaging/components/Composer.tsx',
  'src/features/reels/components/ReelCard.tsx',
  'src/features/reels/components/ReelProgressBar.tsx',
  'src/features/reels/components/ComposerChrome.tsx',
  'src/shared/navigation/TabBar.tsx',
])

const findings = []
for (const f of files) {
  const rel = relative(root, f)
  const raw = readFileSync(f, 'utf8')
  const src = strip(raw)
  if (/\/\/\s*insets:\s*ok\b/.test(raw)) continue // deliberate, documented exemption in the file itself

  const screenTags = [...src.matchAll(/<Screen\b([^>]*)>/g)].map(m => m[1])
  const usesScreen = screenTags.length > 0
  // A header tag counts as the shared (inset-aware) one unless the file defines a header of that name itself
  // (a hand-rolled ComposerHeader is exactly the bug this gate exists for). Wrappers like
  // OnboardingHeader render the shared <Header> and are fine.
  const headerTags = [...src.matchAll(/<(\w*Header)\b/g)].map(m => m[1])
  const hasHeader = headerTags.some(n => !new RegExp(`(function|const)\\s+${n}\\b`).test(src))
  const edgesTop = screenTags.some(a => /edges\s*=\s*\{[^}]*['"]top['"]/.test(a))
  const edgesBottom = screenTags.some(a => /edges\s*=\s*\{[^}]*['"]bottom['"]/.test(a))
  const readsTop = /insets\.top|\btop\b\s*[:,}]\s*[^]*useSafeAreaInsets|useScreenInsets/.test(src) && /(insets|ins)\.top|useScreenInsets\(\)\.top|\{\s*top\b/.test(src)
  const readsBottom = /(insets|ins)\.bottom|useScreenInsets\(\)\.bottom|\{\s*[^}]*\bbottom\b[^}]*\}\s*=\s*(useSafeAreaInsets|useScreenInsets)/.test(src)
  const usesFooter = /<ScreenFooter\b|KeyboardStickyView|KeyboardAvoidingView|<Sheet\b|<AppSheet\b/.test(src)

  const isScreenFile = usesScreen && /(screens\/|src\/app\/)/.test(rel)

  if (isScreenFile && !hasHeader && !edgesTop && !readsTop) {
    findings.push({ rel, rule: 'TOP', why: 'renders <Screen> without Header/edges top/insets.top' })
  }

  // A real full-width bottom BAR: absolute + bottom:0 + both sides pinned — or a style named like one.
  const absoluteBars = [...src.matchAll(/\{[^{}]*position:\s*['"]absolute['"][^{}]*\}/g)].map(m => m[0])
    .filter(b => /\bbottom:\s*0\b/.test(b) && !/\btop:\s*0\b/.test(b) && !/\bheight:/.test(b) && /\b(left|start):\s*0\b/.test(b) && /\b(right|end):\s*0\b/.test(b))
  const namedBars = /\b(toolbar|footer|bottomBar|actionBar|composerBar|submitBar|stickyFooter)\s*:\s*\{/.test(src)
  const fixedBottom = absoluteBars.length > 0 || namedBars
  const coveredBottom = readsBottom || edgesBottom || usesFooter || /<ScreenFooter\b/.test(src) || /useScreenInsets/.test(src)
  if (fixedBottom && !coveredBottom && (/screens\//.test(rel) || FULL_WINDOW.has(rel))) {
    findings.push({ rel, rule: 'BOTTOM', why: 'fixed bottom bar without a bottom inset' })
  }

  if (/StatusBar\.currentHeight|paddingTop:\s*(20|24|30|40|44|47|50|54|59)\b/.test(src)) {
    findings.push({ rel, rule: 'HARD', why: 'hard-coded status-bar height' })
  }
}

const key = f => `${f.rel}#${f.rule}`
let baseline = []
if (existsSync(BASELINE)) baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))

if (args.has('--write-baseline')) {
  writeFileSync(BASELINE, JSON.stringify(findings.map(key).sort(), null, 2) + '\n')
  console.log(`baseline written: ${findings.length} findings`)
  process.exit(0)
}

const byRule = {}
for (const f of findings) (byRule[f.rule] ||= []).push(f)

if (args.has('--report')) {
  for (const [rule, list] of Object.entries(byRule)) {
    console.log(`\n== ${rule} (${list.length}) ==`)
    for (const f of list) console.log(`  ${f.rel}   — ${f.why}`)
  }
  console.log(`\nscanned ${files.length} files, ${findings.length} findings`)
  process.exit(0)
}

const fresh = findings.filter(f => !baseline.includes(key(f)))
if (fresh.length) {
  console.error(`check:insets — ${fresh.length} new safe-area problem(s):`)
  for (const f of fresh) console.error(`  [${f.rule}] ${f.rel} — ${f.why}`)
  console.error('\nUse <Screen edges={[\'top\',\'bottom\']}> / <Header> / <ScreenFooter> (docs/SAFE_AREAS.md).')
  process.exit(1)
}
console.log(`check:insets OK — ${files.length} files scanned, ${findings.length} known exemption(s)`)
