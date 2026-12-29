// Strings registered, no yellow, no text in logs, English-only, realtime and busy wiring.
// Run: npm run test:postactions
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { POST_STRINGS, POST_PLURALS, pt, ptCount } from '../strings.ts'

const root = new URL('../../../../', import.meta.url)
const read = f => readFileSync(new URL(f, root), 'utf8')

/* The files this feature added or rewrote. */
const FILES = [
  'features/posts/lib/strings.ts', 'features/posts/lib/postActions.ts', 'features/posts/lib/postEdit.ts',
  'features/posts/lib/postDeleteFlow.ts', 'features/posts/lib/deleted.ts', 'features/posts/hooks/usePostActions.tsx',
  'features/posts/hooks/usePostText.ts', 'features/posts/lib/postDelete.ts', 'features/posts/components/PostMenuSheet.tsx',
  'features/posts/components/UnavailablePost.tsx', 'features/posts/components/PostLiveSync.tsx',
  'features/posts/screens/PostIdEditScreen.tsx', 'features/posts/screens/PostIdEditMediaScreen.tsx',
  'features/posts/screens/RecentlyDeletedScreen.tsx',
]

test('every key of BRIEF 4.5 exists, in English', () => {
  const need = ['edit', 'delete', 'editTitle', 'save', 'saving', 'edited', 'editedAt', 'discardTitle', 'discard', 'keepEditing',
    'deleteTitle', 'deleteBody', 'deleted', 'undo', 'recentlyDeleted', 'restore', 'deleteForever', 'deleteForeverBody', 'restored',
    'removeImage', 'cantRemoveLast', 'conflict', 'offline', 'unavailable', 'deletedLive', 'editFailed', 'deleteFailed']
  for (const k of need) assert.ok(POST_STRINGS[`post.${k}`]?.en, `post.${k}`)
})

test('the exact copy the brief asks for', () => {
  assert.equal(pt('en', 'post.deleted'), 'Post deleted')
  assert.equal(pt('en', 'post.deleteTitle'), 'Delete this post?')
  assert.equal(pt('en', 'post.deleteFailed'), 'We couldn’t delete this. Try again.'.replace('’', '\u2019'))
  assert.equal(pt('en', 'post.unavailable'), 'This post is no longer available.')
  assert.equal(pt('en', 'post.deletedLive'), 'This post was deleted.')
  assert.equal(pt('en', 'post.offline'), 'No connection. Try again.')
  assert.equal(pt('en', 'post.conflict'), 'This post changed on another device. Reload to edit.')
  assert.equal(pt('en', 'post.cantRemoveLast'), 'A post needs at least one photo. Delete the post instead.')
  assert.equal(ptCount('en', 'post.daysLeft', 1), '1 day left')
  assert.equal(ptCount('en', 'post.daysLeft', 12), '12 days left')
})

test('English only: no Arabic or Kurdish drafts were added (owner rule 2026-12-26)', () => {
  for (const [k, row] of Object.entries({ ...POST_STRINGS, ...POST_PLURALS }))
    assert.deepEqual(Object.keys(row), ['en'], k)
})

test('the strings table is registered in the catalogs test with an exact count', () => {
  const t = read('shared/i18n/__tests__/catalogs.test.mjs')
  const n = Object.keys(POST_STRINGS).length
  assert.ok(t.includes("'post actions (POST_STRINGS)': { ar: {}, ckb: {}, ...fromRows(POST_STRINGS) }"))
  assert.ok(t.includes("'post actions counts (POST_PLURALS)': { ar: {}, ckb: {}, ...fromRows(POST_PLURALS) }"))
  assert.ok(t.includes(`'post actions (POST_STRINGS)': { ar: ${n}, ckb: ${n} }`), 'KNOWN_MISSING is exact')
})

test('no yellow, in any file this feature owns (the brand is navy; Delete uses the destructive colour)', () => {
  const yellow = /#(?:f[bcd][0-9a-f]{4}|ff[cd][0-9a-f]{3}|eab308|facc15|fde047|ffc107|ffd600)\b|\bamber\b|\byellow\b/i
  for (const f of FILES) assert.doesNotMatch(read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), yellow, f)
})

test('no text reaches a log: the feature never calls console.* or logs a caption', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /console\.(log|warn|error|info|debug)/, f)
})

test('destructive Delete uses the app destructive style, not a hard-coded colour', () => {
  const sheet = read('features/posts/components/PostMenuSheet.tsx')
  assert.match(sheet, /destructive/)
  for (const f of FILES) assert.doesNotMatch(read(f), /#(?:d32f2f|ff3b30|e53935|f44336)\b/i, f)
})

test('a pending edit or delete counts as busy for the update prompt', () => {
  assert.match(read('features/posts/lib/postDelete.ts'), /pushBusy\('upload'\)/)
  assert.match(read('features/posts/screens/PostIdEditScreen.tsx'), /useBusy\('upload'/)
  assert.match(read('features/posts/screens/PostIdEditScreen.tsx'), /useBusy\('typing'/)
})

test('realtime: the three post events are handled and the sync host is mounted', () => {
  const r = read('shared/realtime/realtime.js')
  for (const e of ['POST_UPDATED', 'POST_DELETED', 'POST_RESTORED']) assert.match(r, new RegExp(e))
  assert.match(read('features/notifications/services/notifications.js'), /POST_RESTORED/)
  assert.match(read('app/(app)/_layout.tsx'), /PostLiveSync/)
  const live = read('features/posts/components/PostLiveSync.tsx')
  assert.match(live, /notePostDeleted/); assert.match(live, /notePostRestored/)
})

test('the edit screen guards leaving, checks the connection, and sends the version', () => {
  const s = read('features/posts/screens/PostIdEditScreen.tsx')
  assert.match(s, /useDiscardGuard/); assert.match(s, /useOnline/); assert.match(s, /version: original\.version/)
  assert.match(read('features/posts/services/posts.js'), /If-Match/)
})

test('the album editor no longer adds, replaces or reorders media', () => {
  const s = read('features/posts/screens/PostIdEditMediaScreen.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.match(s, /replaceAll/)
  assert.doesNotMatch(s, /media\.add\(|launchImageLibraryAsync|DraggableRows|reorder/i)
})

test('the Recently deleted route exists and is a pure re-export', () => {
  assert.ok(readdirSync(new URL('app/(app)/activity/', root)).includes('deleted.tsx'))
  assert.match(read('app/(app)/activity/deleted.tsx'), /export \{ default \}/)
})

test('layout and settings send If-Match too; the edit screen no longer offers tag chips', () => {
  const svc = read('features/posts/services/posts.js')
  assert.match(svc, /editLayout\(id, patch, opts\)/)
  assert.match(svc, /editSettings\(id, patch, opts\)/)
  assert.doesNotMatch(read('features/posts/screens/PostIdEditScreen.tsx'), /TagChipInput|post\.field\.tags/)
  assert.match(read('features/posts/screens/RecentlyDeletedScreen.tsx'), /'gone'/)
})
