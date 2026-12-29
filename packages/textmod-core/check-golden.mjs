/* Golden check for @nibras/textmod-core (npm run test:textmod-core).
   The full golden.json is 2.1 MB (5,612 server decisions the app never makes), so the repo keeps:
     - golden.md5          md5 of the FULL output of `node out/golden.js` (the same md5 as docs/moderation BRIEF Appendix B), and
     - golden.trimmed.json every section except "decisions" (the part the app uses: prepare, chunks, language, skeleton, ...).
   Both must match what the compiled source prints now. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = execFileSync('node', [resolve(here, 'out/golden.js')], { maxBuffer: 64 * 1024 * 1024 })
const md5 = createHash('md5').update(out).digest('hex')
const want = readFileSync(resolve(here, 'golden.md5'), 'utf8').trim()
if (md5 !== want) { console.error(`golden md5 ${md5} != ${want}`); process.exit(1) }
const full = JSON.parse(out.toString('utf8'))
delete full.decisions
const trimmed = JSON.parse(readFileSync(resolve(here, 'golden.trimmed.json'), 'utf8'))
if (JSON.stringify(full) !== JSON.stringify(trimmed)) { console.error('golden.trimmed.json differs from the compiled output'); process.exit(1) }
console.log(`golden ok: md5 ${md5}, ${Object.keys(trimmed).length} sections kept (decisions omitted)`)
