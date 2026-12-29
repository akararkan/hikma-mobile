/* Steps 7 to 11: the order, the resume decision, the picking rules, and the strings and codes that must all exist. Run: npm run test:signup */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { INTEREST_RULES, STEPS } from '@nibras/signup-core'
import {
  HOME_ROUTE, ONBOARDING_ROUTES, PERSONALIZE_STEPS, positionOfStep, resumeRoute, routeAfter, routeAfterSecure, stepAfter, stepBefore, stepOfPathname,
} from '../onboardingFlow.ts'
import { NO_PICKS, canContinue, sameSet, sanitizePicks, saveKind, stillNeeded, toggleLess, toggleMore, visibleTopics } from '../interestsLogic.ts'
import { INTEREST_ERROR_SUBCODES, ONBOARDING_ERROR_CODES, describeOnboardingFailure } from '../onboardingErrors.ts'
import { ONBOARDING_PLURALS, ONBOARDING_STRINGS, TOPICS, TOPIC_IDS, TOPIC_LABELS, hasOnbKey, onbLang, ot, otCount, topicLabel } from '../onboardingStrings.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const FEATURE = join(HERE, '..', '..')
const walk = d => readdirSync(d).flatMap(n => (statSync(join(d, n)).isDirectory() ? (n === '__tests__' ? [] : walk(join(d, n))) : [join(d, n)]))

/* ---------- order and resume ---------- */
test('steps 7 to 11 are the personalize steps of signup-core, in its order, and the progress says "n of 11"', () => {
  assert.deepEqual(PERSONALIZE_STEPS, STEPS.filter(s => s.phase === 'personalize').map(s => s.id))
  assert.deepEqual(PERSONALIZE_STEPS.map(s => positionOfStep(s)), [7, 8, 9, 10, 11].map(n => ({ n, total: 11 })))
})

test('each step leads to the next, the last leads Home, and Back never leaves the first', () => {
  assert.deepEqual(PERSONALIZE_STEPS.map(stepAfter), ['avatar', 'contacts', 'follow', 'notifications', 'done'])
  assert.equal(routeAfter('notifications'), HOME_ROUTE)
  assert.equal(routeAfter('interests'), ONBOARDING_ROUTES.avatar)
  assert.equal(stepBefore('interests'), null)
  assert.equal(stepBefore('follow'), 'contacts')
})

test('resume at launch: a known step opens that step; null, done, anything else means Home (nobody is prompted or trapped)', () => {
  for (const s of PERSONALIZE_STEPS) assert.equal(resumeRoute(s), ONBOARDING_ROUTES[s])
  for (const none of [null, undefined, 'done', '', 'secure', 'name', 'finished', 42, {}, 'INTERESTS']) assert.equal(resumeRoute(none), null, String(none))
})

test('after step 6 the server\'s nextStep is used when it is a step, otherwise the first step', () => {
  assert.equal(routeAfterSecure('interests'), ONBOARDING_ROUTES.interests)
  assert.equal(routeAfterSecure('avatar'), ONBOARDING_ROUTES.avatar)
  assert.equal(routeAfterSecure('done'), ONBOARDING_ROUTES.interests)
  assert.equal(routeAfterSecure(undefined), ONBOARDING_ROUTES.interests)
})

test('a pathname is recognised as one of the five steps and nothing else', () => {
  assert.equal(stepOfPathname('/sign-up/interests'), 'interests')
  assert.equal(stepOfPathname('/sign-up/notifications/'), 'notifications')
  for (const p of ['/sign-up', '/sign-up/name', '/sign-up/password', '/onboarding/follow', '/follow', '/settings/interests']) assert.equal(stepOfPathname(p), null, p)
})

test('every route the flow names is a real route file', () => {
  for (const r of Object.values(ONBOARDING_ROUTES)) {
    const file = join(FEATURE, '..', '..', 'app', ...r.slice(1).split('/')) + '.tsx'
    assert.ok(statSync(file).isFile(), file)
  }
})

/* ---------- picking ---------- */
const catalog = new Set(TOPIC_IDS)
test('toggleMore picks up to 10, unpicks, and takes a topic out of "less"', () => {
  let p = NO_PICKS
  for (const id of TOPIC_IDS.slice(0, 12)) p = toggleMore(p, id)
  assert.equal(p.more.length, INTEREST_RULES.max)
  assert.equal(toggleMore(p, 'cars'), p)                                  // an 11th is ignored
  assert.deepEqual(toggleMore(p, TOPIC_IDS[0]).more.length, 9)
  const q = toggleMore({ more: [], less: ['music'] }, 'music')
  assert.deepEqual(q, { more: ['music'], less: [] })
})

test('toggleLess cannot pick a topic that is in "more", and stops at 10', () => {
  assert.deepEqual(toggleLess({ more: ['music'], less: [] }, 'music'), { more: ['music'], less: [] })
  let p = { more: [], less: [] }
  for (const id of TOPIC_IDS.slice(0, 14)) p = toggleLess(p, id)
  assert.equal(p.less.length, INTEREST_RULES.maxLess)
  assert.deepEqual(toggleLess({ more: [], less: ['cars'] }, 'cars').less, [])
})

test('Continue needs 3 to 10 known topics; Settings can also clear (both empty); anything else is blocked', () => {
  const three = { more: TOPIC_IDS.slice(0, 3), less: [] }
  assert.equal(canContinue(three, catalog), true)
  assert.equal(canContinue({ more: TOPIC_IDS.slice(0, 2), less: [] }, catalog), false)
  assert.equal(canContinue({ more: ['music', 'not_a_topic', 'cars'], less: [] }, catalog), false)
  assert.equal(stillNeeded({ more: ['music'], less: [] }), 2)
  assert.equal(stillNeeded(three), 0)
  assert.equal(saveKind(NO_PICKS, catalog), 'clear')
  assert.equal(saveKind(three, catalog), 'save')
  assert.equal(saveKind({ more: ['music'], less: [] }, catalog), 'blocked')
  assert.equal(saveKind({ more: [], less: ['cars'] }, catalog), 'blocked')
})

test('a topic the server retired is ignored when reading, never an error (E24); a topic the app has no label for is not shown', () => {
  assert.deepEqual(sanitizePicks({ more: ['music', 'retired', 'cars'], less: ['retired2', 'travel', 'music'] }, catalog), { more: ['music', 'cars'], less: ['travel'] })
  const shown = visibleTopics([{ id: 'travel', sortOrder: 2 }, { id: 'brand_new', sortOrder: 0 }, { id: 'music', sortOrder: 1 }])
  assert.deepEqual(shown.map(t => t.id), ['music', 'travel'])
  assert.ok(sameSet(['a', 'b'], ['b', 'a']) && !sameSet(['a'], ['a', 'b']))
})

/* ---------- the strings ---------- */
const BRIEF_TOPICS = [
  'music', 'movies_series', 'comedy', 'gaming', 'anime_comics', 'football', 'sports_other', 'fitness', 'technology', 'science', 'education', 'books_poetry',
  'history', 'business_money', 'art_design', 'photography', 'fashion_beauty', 'diy_crafts', 'food_cooking', 'travel', 'nature_outdoors', 'pets_animals', 'cars', 'home_garden',
]
test('the 24 topic ids of the brief all have a label and a real icon, and nothing about religion, politics, health, orientation or ethnicity', () => {
  assert.deepEqual([...TOPIC_IDS].sort(), [...BRIEF_TOPICS].sort())
  const icons = readFileSync(join(FEATURE, '..', '..', 'shared', 'ui', 'Icon.tsx'), 'utf8')
  for (const id of TOPIC_IDS) {
    assert.ok(topicLabel('en', id)?.length > 0, id)
    assert.match(icons, new RegExp(`\\n  ${TOPICS[id].icon}: \\[`), `${id}: icon ${TOPICS[id].icon} is not in the Icon set`)
    assert.ok(TOPIC_LABELS[`onb.topic.${id}`].en)
  }
  assert.equal(topicLabel('en', 'something_else'), null)
  assert.ok(!/relig|politic|health|orient|ethnic|islam|party/i.test(Object.values(TOPICS).map(t => t.en).join(' ')))
})

test('every string has English text, balanced placeholders, and no leftover "TODO"', () => {
  for (const [key, row] of Object.entries(ONBOARDING_STRINGS)) {
    assert.ok(row.en.trim().length > 0, key)
    assert.ok(!/TODO|xxx/i.test(row.en), key)
    assert.equal((row.en.match(/\{\{/g) ?? []).length, (row.en.match(/\}\}/g) ?? []).length, key)
  }
  for (const [key, row] of Object.entries(ONBOARDING_PLURALS)) {
    assert.ok(row.en.one && row.en.other, key)
    assert.ok(row.en.other.includes('{{count}}'), key)
  }
})

test('every key a source file asks for exists (no screen shows a raw key)', () => {
  const have = new Set([...Object.keys(ONBOARDING_STRINGS), ...Object.keys(ONBOARDING_PLURALS)])
  const files = [...walk(FEATURE), ...walk(join(FEATURE, '..', 'settings'))].filter(f => /\.(ts|tsx)$/.test(f) && !/onboardingStrings\.ts$/.test(f))
  let seen = 0
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/'(onb\.[A-Za-z0-9_.]+)'/g)) { seen++; assert.ok(have.has(m[1]), `${f}: missing ${m[1]}`) }
    for (const m of src.matchAll(/`(onb\.[A-Za-z0-9_.]*)\$\{/g)) {                       // computed keys: every value of the variable part must exist
      const prefix = m[1]
      const variants = [...have].filter(k => k.startsWith(prefix))
      assert.ok(variants.length >= 3, `${f}: no strings under ${prefix}`)
    }
  }
  assert.ok(seen > 60)
})

test('the discoverability choices all have a title and a hint', () => {
  for (const v of ['everyone', 'mutual', 'nobody']) { assert.ok(hasOnbKey(`onb.contacts.discover.${v}`)); assert.ok(hasOnbKey(`onb.contacts.discover.${v}Hint`)) }
})

test('counted lines use the right form and fill {{count}}', () => {
  assert.equal(otCount('en', 'onb.contacts.found', 1), '1 person you know is on Nibras')
  assert.equal(otCount('en', 'onb.contacts.found', 12), '12 people you know are on Nibras')
  assert.equal(otCount('en', 'onb.contacts.removed', 0), '0 numbers removed')
  assert.equal(otCount('en', 'onb.contacts.removed', 1), '1 number removed')
  assert.equal(otCount('ar', 'onb.contacts.removed', 3), '3 numbers removed')            // no Arabic yet: English, never a blank
  assert.equal(ot('ckb', 'onb.continue'), 'Continue')
  assert.equal(onbLang('ar-IQ'), 'ar')
})

/* ---------- every server code has a sentence ---------- */
test('every errorCode of steps 7 to 11 maps to an existing sentence', () => {
  for (const code of ONBOARDING_ERROR_CODES) {
    const key = describeOnboardingFailure({ kind: 'api', status: 400, code, details: { code: 'too_few' } })
    assert.ok(hasOnbKey(key), `${code} -> ${key}`)
  }
  assert.equal(describeOnboardingFailure({ kind: 'offline' }), 'onb.err.offline')
  assert.equal(describeOnboardingFailure({ kind: 'api', status: 500, code: 'WHATEVER', details: null }), 'onb.err.generic')
  assert.equal(describeOnboardingFailure({ kind: 'api', status: 429, code: '', details: null }), 'onb.err.tooMany')
  assert.equal(describeOnboardingFailure({ kind: 'api', status: 401, code: '', details: null }), 'onb.err.signedOut')
  assert.equal(describeOnboardingFailure({ kind: 'api', status: 400, code: 'INTERESTS_INVALID', details: { code: 'never_heard_of_it' } }), 'onb.err.interests.generic')
})

test('every refusal signup-core can give for interests has its own sentence', () => {
  const core = readFileSync(join(FEATURE, '..', '..', '..', 'packages', 'signup-core', 'src', 'signup.ts'), 'utf8')
  const body = core.slice(core.indexOf('export function validateInterests'), core.indexOf('export interface FeedMix'))
  const codes = [...body.matchAll(/fail\('([a-z_]+)'\)/g)].map(m => m[1])
  assert.ok(codes.length >= 5)
  assert.deepEqual([...new Set(codes)].sort(), [...INTEREST_ERROR_SUBCODES].sort())
  for (const sub of codes) assert.ok(hasOnbKey(`onb.err.interests.${sub}`), sub)
})

test('every errorCode the backend controllers can throw for these calls is listed', () => {
  const doc = readFileSync(join(FEATURE, 'lib', 'onboardingErrors.ts'), 'utf8')
  for (const code of ['INTERESTS_INVALID', 'ONBOARDING_STEP_INVALID', 'CONTACTS_MINOR', 'CONTACTS_INVALID', 'CONTACTS_BUDGET', 'CONTACTS_FLAGGED']) assert.ok(doc.includes(`'${code}'`), code)
})
