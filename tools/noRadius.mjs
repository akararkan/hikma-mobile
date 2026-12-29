// noRadius.mjs — fails the build when chat code uses rounded corners.
// Usage: node noRadius.mjs <dir> [<dir> ...]     Exit code 1 when something is found.
// Allow one line on purpose with a comment on the same line:  radius-ok: <reason>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.scss', '.html', '.kt', '.java', '.swift', '.xml', '.dart']);
const SKIP_DIR = new Set(['node_modules', '.git', 'build', 'dist', 'out', 'Pods', '.next']);
const RULES = [
  [/border(?:Top|Bottom)?(?:Left|Right|Start|End)?Radius/, 'borderRadius (React Native)'],
  [/border(?:-(?:top|bottom))?(?:-(?:left|right|start|end))?-radius/, 'border-radius (CSS)'],
  [/(?<![\w-])rounded(?:-[a-z0-9\[\]./]+)*(?![\w-])/, 'rounded-* (Tailwind) or the word "rounded"'],
  [/corner[Rr]adius|cornerRadii|RoundedCornerShape|setCornerRadius|cornerCurve|borderCurve/, 'native corner radius'],
  [/clip-path\s*:\s*(?:circle|ellipse|inset\([^)]*round)|clipPath\s*:\s*['"`]?(?:circle|ellipse)/, 'clip-path circle / ellipse'],
  [/shape\s*=\s*["']oval["']|android:shape="oval"|<corners\b/, 'Android oval / corners shape'],
  [/\bCircleShape\b|\bCapsule\(|\b[Cc]lipShape\(\s*(?:Circle|Capsule)/, 'circle / capsule shape'],
];

export function scanText(text) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    if (/radius-ok:/.test(line)) return;
    for (const [re, label] of RULES) if (re.test(line)) { hits.push({ line: i + 1, label, text: line.trim().slice(0, 120) }); break; }
  });
  return hits;
}

export function scanDir(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { if (!SKIP_DIR.has(name)) out.push(...scanDir(p)); continue; }
    if (!EXT.has(extname(name))) continue;
    for (const h of scanText(readFileSync(p, 'utf8'))) out.push({ file: p, ...h });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) { console.error('usage: node noRadius.mjs <dir> [<dir>...]'); process.exit(2); }
  const hits = dirs.flatMap(scanDir);
  for (const h of hits) console.log(`${h.file}:${h.line}  ${h.label}  ${h.text}`);
  console.log(hits.length ? `\n${hits.length} rounded-corner use(s) found.` : 'No rounded corners found.');
  process.exit(hits.length ? 1 : 0);
}
