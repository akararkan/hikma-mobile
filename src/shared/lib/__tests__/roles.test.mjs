// RBAC on the client (backend docs/security/RBAC.md): two roles only (USER | ADMIN), everyone publishes everything,
// content EDIT is owner-only — even for ADMIN. Run: node --test src/shared/lib/__tests__/roles.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeRole, holdsRole, isVerifiedFlag, canEditContent, canModerateContent } from '../roles.ts'
import { canAnswerRole, canAskRole, canManageAnswer, canRemoveAnswer, canManageQuestion } from '../../../features/qna/components/gate.ts'

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

test('normalizeRole: only the literal ADMIN is elevated; every legacy or unknown value is USER', () => {
  assert.equal(normalizeRole('ADMIN'), 'ADMIN')
  assert.equal(normalizeRole(' admin '), 'ADMIN')
  for (const legacy of ['USER', 'SCHOLAR', 'RESEARCHER', 'MODERATOR', 'SUPPORT', 'ANALYST', 'SUPER_ADMIN', 'ROLE_ADMIN', '', null, undefined, 7]) {
    assert.equal(normalizeRole(legacy), 'USER')
  }
})

test('holdsRole fails closed: a gate naming a removed role matches nobody', () => {
  assert.equal(holdsRole({ role: 'SCHOLAR' }, 'USER'), true)
  assert.equal(holdsRole({ role: 'SCHOLAR' }, 'ADMIN'), false)
  assert.equal(holdsRole({ role: 'SCHOLAR' }, 'SCHOLAR', 'RESEARCHER', 'MODERATOR', 'SUPER_ADMIN'), false)
  assert.equal(holdsRole({ role: 'ADMIN' }, ['ADMIN']), true)
  assert.equal(holdsRole(null, 'ADMIN'), false)
})

test('isVerifiedFlag follows the server flag or badges — never a role', () => {
  assert.equal(isVerifiedFlag({ verified: true }), true)
  assert.equal(isVerifiedFlag({ verified: false, badges: [{}] }), false)
  assert.equal(isVerifiedFlag({ badges: [{}] }), true)
  assert.equal(isVerifiedFlag({ role: 'SCHOLAR' }), false)
  assert.equal(isVerifiedFlag(null), false)
})

test('canEditContent: owner only — ADMIN cannot edit somebody else\'s publication', () => {
  const admin = { id: 'a1', role: 'ADMIN' }
  const author = { id: 'u7' }
  assert.equal(canEditContent(author, { author: 'u7' }), true)
  assert.equal(canEditContent(admin, { author: 'u7' }), false)
  assert.equal(canEditContent(admin, { author: 'a1' }), true)
  assert.equal(canEditContent(admin, { author: 'u7', canEdit: true }), true)      // the server is the authority
  assert.equal(canEditContent(author, { author: 'u7', canEdit: false }), false)
  assert.equal(canEditContent(null, { author: 'u7' }), false)
  assert.equal(canModerateContent({ role: 'ADMIN' }), true)
  assert.equal(canModerateContent({ role: 'MODERATOR' }), false)
})

test('Q&A: everyone signed in can ask and answer; only the owner edits; ADMIN edits nothing of others', () => {
  const user = { id: 'u1', role: 'USER' }
  const admin = { id: 'a1', role: 'ADMIN' }
  assert.equal(canAskRole(user), true)
  assert.equal(canAnswerRole(user), true)
  assert.equal(canAskRole(null), false)
  const question = { author: 'u2' }
  // answers
  assert.equal(canManageAnswer(user, question, 'u1'), true)            // my own answer
  assert.equal(canManageAnswer(user, question, 'u9'), false)           // somebody else's
  assert.equal(canManageAnswer({ id: 'u2' }, question, 'u9'), false)   // the question's author does not EDIT others' answers
  assert.equal(canManageAnswer(admin, question, 'u9'), false)          // ADMIN neither
  // removing an answer: its author, or the question's author — still never an admin override here
  assert.equal(canRemoveAnswer({ id: 'u2' }, question, 'u9'), true)
  assert.equal(canRemoveAnswer(admin, question, 'u9'), false)
  // questions
  assert.equal(canManageQuestion({ id: 'u2' }, question), true)
  assert.equal(canManageQuestion(admin, question), false)
})

/* ---- account-type UI must stay gone ------------------------------------------------------------------------ */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (!['mocks', 'mock', '__tests__'].includes(e.name)) walk(p, out) }
    else if (/\.(tsx?|jsx?)$/.test(e.name) && !/mock(World)?\.(ts|js)$/.test(e.name)) out.push(p)
  }
  return out
}

test('no source file gates on a removed role, renders a role chip or filters people by account type', () => {
  const banned = [
    [/['"]SCHOLAR['"]/, "role literal 'SCHOLAR'"],
    [/['"]RESEARCHER['"]/, "role literal 'RESEARCHER'"],
    [/['"]MODERATOR['"]/, "role literal 'MODERATOR'"],
    [/['"]ANALYST['"]/, "role literal 'ANALYST'"],
    [/['"]SUPER_ADMIN['"]/, "role literal 'SUPER_ADMIN'"],
    [/RoleBadge|RoleTag|ScholarMark/, 'a role chip / scholar seal component'],
    [/isScholarAuthor|loadScholars|scholarExtra/, 'the Scholars feed tab code'],
    [/eligibleContributor/, 'the eligibleContributor role filter'],
  ]
  const hits = []
  for (const f of walk(SRC)) {
    if (f.endsWith(path.join('lib', 'roles.ts'))) continue
    const s = fs.readFileSync(f, 'utf8')
    for (const [re, name] of banned) if (re.test(s)) hits.push(`${path.relative(SRC, f)}: ${name}`)
  }
  assert.deepEqual(hits, [])
})

test('the home feed has no Scholars tab', () => {
  const tab = fs.readFileSync(path.join(SRC, 'features', 'feeds', 'screens', 'TabScreen.tsx'), 'utf8')
  assert.doesNotMatch(tab, /value: 'scholars'/)
})
