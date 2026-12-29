// Generates docs/create/mediaLayout.generated.js — the plain-JS copy of src/shared/lib/mediaLayout.ts — so web and
// other tooling can diff or vendor the SAME logic. Node 24+ (module.stripTypeScriptTypes).
// Run: node scripts/gen-media-layout-js.mjs   (add --check to fail when the committed copy is stale)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(resolve(root, 'src/shared/lib/mediaLayout.ts'), 'utf8')
const out = '// GENERATED from src/shared/lib/mediaLayout.ts by scripts/gen-media-layout-js.mjs — do not edit.\n' +
  stripTypeScriptTypes(src, { mode: 'strip' })
const file = resolve(root, 'docs/create/mediaLayout.generated.js')
if (process.argv.includes('--check')) {
  const same = existsSync(file) && readFileSync(file, 'utf8') === out
  if (!same) { console.error('docs/create/mediaLayout.generated.js is stale — run node scripts/gen-media-layout-js.mjs'); process.exit(1) }
  console.log('generated copy is current'); process.exit(0)
}
writeFileSync(file, out)
console.log('wrote', file)
