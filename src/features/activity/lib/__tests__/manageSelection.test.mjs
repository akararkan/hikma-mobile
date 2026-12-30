/* Select mode rules: the 100 cap, Select all on this screen, E4, E5, swipe between tabs. Run: npm run test:activitymanage */
import test from 'node:test'
import assert from 'node:assert/strict'
import { SELECT_CAP, deselectAll, isSelectable, noSelection, pick, prune, selectAll, tabBySwipe, toggle } from '../manageSelection.ts'

const row = (id, extra = {}) => ({ id, key: `post:${id}`, tab: 'posts', kind: 'post', at: 0, available: true, reviewState: null, ...extra })
const rows = (n) => Array.from({ length: n }, (_, i) => row(`r${i}`))

test('toggle adds and removes; the 101st is refused and nothing changes', () => {
  let s = noSelection
  for (let i = 0; i < SELECT_CAP; i++) { const r = toggle(s, `k${i}`); assert.equal(r.capped, false); s = r.next }
  assert.equal(s.size, 100)
  const over = toggle(s, 'k100')
  assert.equal(over.capped, true)
  assert.equal(over.next, s)
  const off = toggle(s, 'k5')
  assert.equal(off.next.size, 99)
  assert.equal(toggle(off.next, 'k100').capped, false)          // room again after one is unticked
})

test('Select all picks the rows on screen, in order, up to 100, and says when it stopped short', () => {
  const r = selectAll(noSelection, rows(30))
  assert.equal(r.next.size, 30)
  assert.equal(r.capped, false)
  assert.equal(r.allSelected, true)
  const big = selectAll(noSelection, rows(150))
  assert.equal(big.next.size, 100)
  assert.equal(big.capped, true)
  assert.equal(big.allSelected, false)
  assert.ok(big.next.has('post:r0') && big.next.has('post:r99') && !big.next.has('post:r100'))
})

test('rows the moderators removed cannot be picked', () => {
  const list = [row('a'), row('b', { reviewState: 'removed' }), row('c', { reviewState: 'under_review' })]
  assert.equal(isSelectable(list[1]), false)
  assert.equal(isSelectable(list[2]), true)                     // held: it can be deleted
  const r = selectAll(noSelection, list)
  assert.deepEqual([...r.next], ['post:a', 'post:c'])
  assert.equal(r.allSelected, true)
  assert.deepEqual(pick(new Set(['post:a', 'post:b']), list).map(i => i.id), ['a'])
})

test('deselect all on screen leaves other picks alone', () => {
  const sel = new Set(['post:r0', 'post:r1', 'post:elsewhere'])
  assert.deepEqual([...deselectAll(sel, rows(2))], ['post:elsewhere'])
})

test('E5: select all, then new rows arrive: only the selected rows are acted on', () => {
  const before = rows(5)
  const sel = selectAll(noSelection, before).next
  const after = [row('new1'), row('new2'), ...before]            // two new items landed at the top
  assert.deepEqual(pick(sel, after).map(i => i.id), ['r0', 'r1', 'r2', 'r3', 'r4'])
})

test('a row that left the list (refresh, deleted elsewhere) falls out of the selection', () => {
  const sel = new Set(['post:r0', 'post:r1', 'post:gone'])
  assert.deepEqual([...prune(sel, rows(3))].sort(), ['post:r0', 'post:r1'])
  assert.equal(prune(sel, [...rows(3), row('gone')]), sel)       // nothing left: same object, no re-render
})

test('E4: the screen starts a tab change from the empty selection', () => {
  assert.equal(noSelection.size, 0)
  assert.equal(pick(noSelection, rows(10)).length, 0)
})

test('pick never returns more than the cap', () => {
  const list = rows(200)
  const sel = new Set(list.map(i => i.key))
  assert.equal(pick(sel, list).length, 100)
})

test('swipe: toward the start edge goes to the next tab, mirrored in right-to-left, short or vertical swipes do nothing', () => {
  assert.equal(tabBySwipe('posts', -120, 5, false), 'comments')
  assert.equal(tabBySwipe('comments', -120, 5, false), 'likes')
  assert.equal(tabBySwipe('likes', -120, 5, false), null)        // at the end
  assert.equal(tabBySwipe('comments', 120, 5, false), 'posts')
  assert.equal(tabBySwipe('posts', 120, 5, true), 'comments')    // RTL: the next tab is toward the left edge... swiping right
  assert.equal(tabBySwipe('posts', -30, 0, false), null)
  assert.equal(tabBySwipe('posts', -100, 90, false), null)       // mostly vertical: a scroll
})
