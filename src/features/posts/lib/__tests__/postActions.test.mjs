// Edit and delete your own posts: who sees what, in which order, and where it is wired.
// Run: npm run test:postactions
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isOwner, postMenuPlan, deleteIsLast } from '../postActions.ts'

const ME = 'u1'
const OTHER = 'u2'
const row = { author: ME, canEdit: undefined, status: 'PUBLISHED' }

/* ---- visibility matrix: owner / other / guest, for every subject ---- */

test('POST menu: the owner sees Edit first and Delete last', () => {
  const plan = postMenuPlan({ subject: 'POST', viewerId: ME, ...row })
  assert.equal(plan[0], 'edit')
  assert.equal(plan.at(-1), 'delete')
  assert.ok(deleteIsLast(plan))
  assert.equal(plan.filter(x => x === 'delete').length, 1)
  assert.ok(!plan.includes('report'), 'an owner does not report their own post')
})

test('POST menu: another person never sees Edit or Delete, and gets Report', () => {
  for (const feed of [true, false]) {
    const plan = postMenuPlan({ subject: 'POST', viewerId: ME, author: OTHER, feed })
    assert.ok(!plan.includes('edit') && !plan.includes('delete'))
    assert.equal(plan.at(-1), 'report')
  }
})

test('POST menu: a guest never sees Edit, Delete or Report, even on a row that says canEdit', () => {
  for (const viewerId of [null, undefined, '']) {
    const plan = postMenuPlan({ subject: 'POST', viewerId, author: ME, canEdit: true, feed: true })
    assert.ok(!plan.includes('edit') && !plan.includes('delete') && !plan.includes('report'))
    assert.ok(!plan.includes('saveToCollection'))
  }
  assert.equal(isOwner({ viewerId: null, author: ME, canEdit: true }), false)
})

test('the server\'s canEdit wins over the author id; an admin takedown is never editable', () => {
  assert.equal(isOwner({ viewerId: ME, author: OTHER, canEdit: true }), true)   // e.g. a co-author
  assert.equal(isOwner({ viewerId: ME, author: ME, canEdit: false }), false)
  assert.equal(isOwner({ viewerId: ME, author: { id: ME } }), true)             // author as an object
  assert.equal(isOwner({ viewerId: ME, author: ME, canEdit: true, status: 'REMOVED' }), false)
})

test('an old server (no canEdit) falls back to comparing author ids as strings', () => {
  assert.equal(isOwner({ viewerId: 7, author: '7' }), true)
  assert.equal(isOwner({ viewerId: 7, author: '8' }), false)
})

test('feed-only items appear only where a feed asked, and never for the owner', () => {
  const feed = postMenuPlan({ subject: 'POST', viewerId: ME, author: OTHER, feed: true, hasFriend: true })
  assert.deepEqual(feed.filter(x => ['why', 'notInterested', 'showFewer', 'muteFriend', 'hide'].includes(x)), ['why', 'notInterested', 'showFewer', 'muteFriend', 'hide'])
  const noFeed = postMenuPlan({ subject: 'POST', viewerId: ME, author: OTHER })
  assert.ok(!noFeed.includes('why') && !noFeed.includes('hide'))
  const own = postMenuPlan({ subject: 'POST', viewerId: ME, author: ME, feed: true })
  assert.ok(!own.includes('why') && !own.includes('hide'))
})

test('COMMENT menu: Edit and Delete for the author, Report and Copy for others, Copy for guests', () => {
  const own = postMenuPlan({ subject: 'COMMENT', viewerId: ME, author: ME, canReply: true })
  assert.deepEqual(own, ['edit', 'reply', 'copyText', 'delete'])
  const other = postMenuPlan({ subject: 'COMMENT', viewerId: ME, author: OTHER, canReply: true })
  assert.deepEqual(other, ['reply', 'copyText', 'report'])
  const guest = postMenuPlan({ subject: 'COMMENT', viewerId: null, author: OTHER })
  assert.deepEqual(guest, ['copyText'])
  assert.deepEqual(postMenuPlan({ subject: 'COMMENT', viewerId: ME, author: ME, canEditHere: false }), ['copyText', 'delete'])
})

test('STORY menu: Delete only for the owner, Report for others, nothing for guests', () => {
  assert.deepEqual(postMenuPlan({ subject: 'STORY', viewerId: ME, author: ME }), ['delete'])
  assert.deepEqual(postMenuPlan({ subject: 'STORY', viewerId: ME, author: OTHER }), ['report'])
  assert.deepEqual(postMenuPlan({ subject: 'STORY', viewerId: null, author: ME }), [])
})

test('Delete is last in every owner menu, and appears nowhere for non-owners', () => {
  for (const subject of ['POST', 'COMMENT', 'STORY'])
    for (const feed of [true, false])
      for (const [viewerId, author] of [[ME, ME], [ME, OTHER], [null, ME]]) {
        const plan = postMenuPlan({ subject, viewerId, author, feed, canReply: true })
        assert.ok(deleteIsLast(plan), `${subject} ${viewerId}/${author}`)
        if (viewerId !== author) assert.ok(!plan.includes('delete') && !plan.includes('edit'))
      }
})

/* ---- every place uses the one model (a source scan: the screens are React and cannot run under node) ---- */

const src = f => readFileSync(new URL(`../../../../${f}`, import.meta.url), 'utf8')
test('every place that shows a post menu goes through the shared plan', () => {
  const viaHook = [
    'features/profiles/components/ProfileView.tsx',
    'features/posts/screens/SavedScreen.tsx',
    'features/search/screens/TagPageV2Screen.tsx',
    'features/reels/screens/ReelsAuthorAuthorIdScreen.tsx',
  ]
  for (const f of viaHook) assert.match(src(f), /usePostActions/, f)
  for (const f of ['features/posts/hooks/usePostActions.tsx', 'features/posts/components/PostMenuSheet.tsx'])
    assert.match(src(f), /postMenuPlan/, f)
  assert.match(src('features/feeds/screens/TabScreen.tsx'), /PostMenuSheet|usePostActions/)
  assert.match(src('features/posts/screens/PostIdScreen.tsx'), /PostMenuSheet|usePostActions/)
  assert.match(src('features/reels/lib/reelMenu.ts'), /canEdit/)
})
