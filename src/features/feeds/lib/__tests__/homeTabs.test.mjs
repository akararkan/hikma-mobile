// Home tabs: For you and Following; nothing a server sends is hidden; empty states are never blank.
// Run: npm run test:feedtabs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  HOME_TAB_OPTIONS, DEFAULT_HOME_TAB, surfaceOf, isDrawable, drawableRows, shouldReadAnotherPage, emptyKindOf, EMPTY_COPY, MAX_EMPTY_PAGES,
} from '../homeTabs.ts'

test('Home offers exactly For you and Following, For you first; Latest is gone', () => {
  assert.deepEqual(HOME_TAB_OPTIONS.map(o => o.label), ['For you', 'Following'])
  assert.deepEqual(HOME_TAB_OPTIONS.map(o => o.value), ['for-you', 'following'])
  assert.equal(DEFAULT_HOME_TAB, 'for-you')
})

test('the impression context follows the tab', () => {
  assert.equal(surfaceOf('for-you'), 'FOR_YOU')
  assert.equal(surfaceOf('following'), 'FOLLOWING')
})

test('server rows are kept in order; only unreadable rows and empty Reels carousels are dropped', () => {
  const rows = [{ id: 'a', kind: 'POST' }, null, { id: 'u1', kind: 'REELS_UNIT', reels: [] }, { id: 'r', kind: 'RESEARCH' }, { id: 'u2', kind: 'REELS_UNIT', reels: [{ id: 1 }] }, { id: 'q', kind: 'QUESTION' }, undefined, { id: 'p' }]
  assert.deepEqual(drawableRows(rows).map(r => r.id), ['a', 'r', 'u2', 'q', 'p'])
  assert.equal(isDrawable({ kind: 'REELS_UNIT' }), false)
  assert.deepEqual(drawableRows(null), [])
})

test('a page with nothing drawable but a cursor reads on, at most three times', () => {
  assert.equal(shouldReadAnotherPage({ drawable: 0, nextCursor: 'c', tries: 1 }), true)
  assert.equal(shouldReadAnotherPage({ drawable: 0, nextCursor: 'c', tries: MAX_EMPTY_PAGES }), false)
  assert.equal(shouldReadAnotherPage({ drawable: 2, nextCursor: 'c', tries: 1 }), false)
  assert.equal(shouldReadAnotherPage({ drawable: 0, nextCursor: null, tries: 1 }), false)
})

test('empty states are never blank, and say the right thing per tab', () => {
  assert.equal(emptyKindOf({ tab: 'for-you', count: 3, loading: false, degraded: false }), 'none')
  assert.equal(emptyKindOf({ tab: 'for-you', count: 0, loading: true, degraded: false }), 'none')
  assert.equal(emptyKindOf({ tab: 'for-you', count: 0, loading: false, degraded: false }), 'quiet')
  assert.equal(emptyKindOf({ tab: 'following', count: 0, loading: false, degraded: false }), 'following')
  assert.equal(emptyKindOf({ tab: 'for-you', count: 0, loading: false, degraded: true }), 'degraded')
  assert.equal(emptyKindOf({ tab: 'following', count: 0, loading: false, degraded: true }), 'degraded')
  assert.equal(EMPTY_COPY.quiet.title, 'Your feed is quiet')
  assert.equal(EMPTY_COPY.following.title + '. ' + EMPTY_COPY.following.message, 'Nothing from people you follow yet. Follow people to fill this tab.')
})

/* ---- the screen is wired to all of it (a source scan: the screen is React) ---- */
const src = readFileSync(new URL('../../screens/TabScreen.tsx', import.meta.url), 'utf8')
test('the Home screen uses the two tabs, the drawable filter and the empty states', () => {
  assert.match(src, /HOME_TAB_OPTIONS/)
  assert.match(src, /drawableRows/)
  assert.match(src, /emptyKindOf/)
  assert.match(src, /surfaceOf\(tab\)/)
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /label: 'Latest'|'latest'/)
  assert.match(src, /api\.feed\.following/)
  assert.match(src, /api\.feed\.forYou/)
})

test('an empty warm boot page is never handed to the screen', () => {
  const w = readFileSync(new URL('../../components/feedWarm.ts', import.meta.url), 'utf8')
  assert.match(w, /!res\.items\.length/)
})
