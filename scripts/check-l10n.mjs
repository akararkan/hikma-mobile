/* Localization debt gate (docs/L10N_A11Y.md §Gates).

   Counts, per file, the patterns that break a right-to-left or translated interface, and compares them with the
   recorded baseline (scripts/l10n-baseline.json). The baseline is the debt that existed when the gate was added;
   it can only shrink:

     · a file whose count RISES fails the check (new debt);
     · a file whose count FALLS passes and asks for `--update`, so the lower number becomes the new ceiling.

   What is counted
     physical-spacing   marginLeft/Right, paddingLeft/Right, borderLeft/Right…, one-sided corner radii
                        → use marginStart/End, paddingStart/End, borderStart…, borderTopStartRadius
     physical-position  left: / right: on a positioned element → start: / end:
     text-align         textAlign 'left' | 'right' → default alignment, or the paragraph's own direction
     row-reverse        flexDirection 'row-reverse' (flips twice when chosen by isRTL)
     hand-plural        `n === 1 ? 'x' : 'xs'` → a catalog plural (Arabic has six forms)
     jsx-text           words written straight into JSX → a catalog key
     prop-text          words written into title= / label= / placeholder= / accessibilityLabel= … → a catalog key
     no-font-scaling    allowFontScaling={false} outside the Text primitive, which scales type itself

   A symmetric pair is not debt and is skipped: `left: 0, right: 0`, or the same radius on both bottom corners,
   reads the same in both directions.

   The counts are regular-expression estimates, good for a trend and for finding work — not a proof. A line that
   is right as written takes `// l10n-ok: <reason>` at its end and is skipped.

   Run:  node scripts/check-l10n.mjs            exits 1 on new debt
         node scripts/check-l10n.mjs --update   records the current (lower) counts
         node scripts/check-l10n.mjs --list jsx-text [path-prefix]   prints the offenders */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const SRC = join(root, 'src')
const BASELINE = join(root, 'scripts/l10n-baseline.json')
const args = process.argv.slice(2)
const UPDATE = args.includes('--update')
const LIST = args.includes('--list') ? args[args.indexOf('--list') + 1] : null
const PREFIX = LIST ? args[args.indexOf('--list') + 2] ?? '' : ''

const SKIP_DIR = new Set(['__tests__', 'node_modules', 'mocks', 'locales'])
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (!SKIP_DIR.has(name)) yield* walk(p) }
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) yield p
  }
}

/* Comments say in words the very things this gate counts, so they are blanked first (line structure is kept). */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/(?! l10n-ok).*$/gm, (m, a) => a)
}

const SIDE_KEYS = /\b(margin|padding)(Left|Right)\b\s*:|\bborder(Left|Right)(Width|Color|Style)?\b\s*:/
const RADIUS = /\bborder(Top|Bottom)(Left|Right)Radius\b\s*:\s*([^,}\n]+)/
const POSITION = /(?<![\w.])(left|right)\s*:\s*([^,}\n]+)/
const TEXT_ALIGN = /textAlign\s*:\s*['"](left|right)['"]/
const ROW_REVERSE = /['"]row-reverse['"]/
const HAND_PLURAL = /===?\s*1\s*\?\s*['"`]/
const JSX_TEXT = />\s*[^<>{}=;()]*[A-Za-z]{3,}[^<>{}=;()]*<\//
const PROP_TEXT = /\b(title|subtitle|label|placeholder|message|description|confirmLabel|cancelLabel|actionLabel|accessibilityLabel|accessibilityHint|caption|emptyTitle|emptyMessage)=["'][^"']*[A-Za-z]{3,}[^"']*["']/
const NO_SCALING = /allowFontScaling=\{false\}/

const mirror = (side) => (side === 'left' ? 'right' : side === 'Left' ? 'Right' : side === 'right' ? 'left' : 'Left')
const near = (lines, i, re) => [i - 2, i - 1, i, i + 1, i + 2].some(j => j >= 0 && j < lines.length && re.test(lines[j]))
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function scan(file) {
  const rel = relative(root, file)
  const isTsx = file.endsWith('.tsx')
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n')
  const hits = []
  const add = (rule, i) => hits.push({ rule, file: rel, line: i + 1, text: lines[i].trim().slice(0, 140) })
  lines.forEach((line, i) => {
    if (/\/\/ l10n-ok/.test(line)) return
    if (SIDE_KEYS.test(line)) add('physical-spacing', i)
    const r = RADIUS.exec(line)
    if (r) {
      const twin = new RegExp(`border${r[1]}${mirror(r[2])}Radius\\s*:\\s*${esc(r[3].trim())}`)
      if (!near(lines, i, twin)) add('physical-spacing', i)
    }
    const p = POSITION.exec(line)
    /* Not a style: a type (`left: number`), a named style or object (`right: {`), a ternary branch (`? left :`). */
    const notStyle = p && (/^(number|string|boolean|\{|\()/.test(p[2].trim()) || /\?\s*(left|right)\s*:/.test(line) || /\b(interface|type)\b/.test(line))
    if (p && !notStyle && !/hitSlop|edges|Insets|inset\b|\binsets\./.test(line)) {
      const twin = new RegExp(`(?<![\\w.])${mirror(p[1])}\\s*:\\s*${esc(p[2].trim())}(?![\\w.])`)
      if (!near(lines, i, twin)) add('physical-position', i)
    }
    if (TEXT_ALIGN.test(line)) add('text-align', i)
    if (ROW_REVERSE.test(line)) add('row-reverse', i)
    if (HAND_PLURAL.test(line)) add('hand-plural', i)
    if (isTsx && JSX_TEXT.test(line)) add('jsx-text', i)
    if (isTsx && PROP_TEXT.test(line)) add('prop-text', i)
    if (NO_SCALING.test(line) && !rel.endsWith('shared/ui/Text.tsx')) add('no-font-scaling', i)
  })
  return hits
}

const all = []
for (const file of walk(SRC)) all.push(...scan(file))

if (LIST) {
  const rows = all.filter(h => h.rule === LIST && h.file.startsWith(PREFIX))
  for (const h of rows) console.log(`${h.file}:${h.line}  ${h.text}`)
  console.log(`\n${rows.length} × ${LIST}${PREFIX ? ` under ${PREFIX}` : ''}`)
  process.exit(0)
}

const RULES = ['physical-spacing', 'physical-position', 'text-align', 'row-reverse', 'hand-plural', 'jsx-text', 'prop-text', 'no-font-scaling']
const current = Object.fromEntries(RULES.map(r => [r, {}]))
for (const h of all) current[h.rule][h.file] = (current[h.rule][h.file] ?? 0) + 1
const total = (map) => Object.values(map).reduce((a, b) => a + b, 0)

if (UPDATE || !existsSync(BASELINE)) {
  const sorted = Object.fromEntries(RULES.map(r => [r, Object.fromEntries(Object.entries(current[r]).sort(([a], [b]) => a.localeCompare(b)))]))
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 1) + '\n')
  console.log(`l10n baseline ${existsSync(BASELINE) && UPDATE ? 'updated' : 'written'}:`)
  for (const r of RULES) console.log(`  ${r.padEnd(18)} ${String(total(current[r])).padStart(5)} in ${Object.keys(current[r]).length} file(s)`)
  process.exit(0)
}

const base = JSON.parse(readFileSync(BASELINE, 'utf8'))
const worse = []
let better = 0
for (const r of RULES) {
  const was = base[r] ?? {}
  for (const [file, n] of Object.entries(current[r])) {
    if (n > (was[file] ?? 0)) worse.push({ rule: r, file, was: was[file] ?? 0, now: n })
  }
  for (const [file, n] of Object.entries(was)) if ((current[r][file] ?? 0) < n) better += n - (current[r][file] ?? 0)
}

console.log('localization debt (now / baseline):')
for (const r of RULES) console.log(`  ${r.padEnd(18)} ${String(total(current[r])).padStart(5)} / ${String(total(base[r] ?? {})).padStart(5)}`)

if (worse.length) {
  console.error(`\n✗ ${worse.length} file(s) gained localization debt:`)
  for (const w of worse.slice(0, 40)) {
    console.error(`  ${w.rule.padEnd(18)} ${w.file}  ${w.was} → ${w.now}`)
    for (const h of all.filter(x => x.rule === w.rule && x.file === w.file).slice(0, 3)) console.error(`      ${h.line}: ${h.text}`)
  }
  console.error('\nUse a catalog key / a logical property, or end the line with `// l10n-ok: <reason>` when it is right as written.')
  process.exit(1)
}
console.log(better ? `\ncheck:l10n OK — ${better} fewer than the baseline. Run \`node scripts/check-l10n.mjs --update\` to lock that in.` : '\ncheck:l10n OK — no new debt.')
