/* "None is missed": a source scan over every screen and component that writes text to the server.
   - every file that calls a text-writing api must handle a held answer (announceHeld / noteHeld / `.held` / isHeld);
   - every file that calls mod.guard must freeze its composer (mod.locked), so "Post anyway" cannot post stale text. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join } from 'node:path'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (n === '__tests__' || n === 'node_modules') continue
    const p = join(dir, n)
    statSync(p).isDirectory() ? walk(p, out) : /\.(tsx|ts)$/.test(n) && out.push(p)
  }
  return out
}
const files = walk(resolve(src, 'features')).filter(p => !p.includes('/services/') && !p.includes('/types/') && !p.endsWith('.d.ts'))
  .map(p => [p.slice(src.length + 1), readFileSync(p, 'utf8')])

/* Writers whose answer can carry `held: true`. Identity (names, username) cannot be held; it is only ever blocked. */
const WRITERS = [
  /api\.posts\.(edit|create|createMultipart|addComment|addReply|editComment)\(/,
  /api\.reels\.(addComment|editComment)\(/,
  /api\.research\.(editComment|addComment|addCommentUpload)\(/,
  /api\.users\.updateProfile\(/,
  /\bqna\.(edit|editAnswer|create|postAnswer|postReanswer|postAnswerUpload|postReanswerUpload)\(/,
]
const HANDLES = /announceHeld|noteHeld|\.held\b|isHeld|heldWrite/

// Known and deliberate: two react-query hooks that no screen calls (useAddComment, useUpdateProfile). Nothing else is exempt.
const EXEMPT = new Set(['features/posts/hooks/queries.ts', 'features/profiles/hooks/queries.ts'])

test('there are write sites to scan', () => {
  const hits = files.filter(([, s]) => WRITERS.some(r => r.test(s)))
  assert.ok(hits.length >= 12, `found ${hits.length}`)
})

test('every write site handles a held answer', () => {
  const missing = files
    .filter(([f, s]) => !EXEMPT.has(f) && WRITERS.some(r => r.test(s)) && !HANDLES.test(s))
    .map(([f]) => f)
  assert.deepEqual(missing, [])
})

test('every composer that calls mod.guard freezes its input while the check or nudge is open', () => {
  const unfrozen = files
    .filter(([, s]) => /\bmod\.guard\(/.test(s) && !/\bmod\.(locked|pending)\b/.test(s))
    .map(([f]) => f)
  assert.deepEqual(unfrozen, [])
})
