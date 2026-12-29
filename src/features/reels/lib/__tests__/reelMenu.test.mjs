// The Reels ⋯ menu plan. Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { reelMenuPlan, CREATOR_IDS } from '../reelMenu.ts'

const base = {
  isMine: false, signedIn: true, hasBody: true, translationShowing: false, isFollowing: false,
  hasFeedback: true, canDownload: false, canRemix: false, pipSupported: true, held: false,
}
const ids = f => reelMenuPlan({ ...base, ...f }).map(e => e.id)

test('a signed-in viewer of someone else\'s reel', () => {
  assert.deepEqual(ids({}), [
    'copyLink', 'share', 'sendMessage', 'addToStory', 'qr', 'saveToCollection',
    'captions', 'speed', 'quality', 'pip', 'pipAuto', 'autoScroll',
    'translate', 'why', 'details',
    'notInterested', 'showFewer', 'hideCreator', 'muteCreator', 'block', 'report',
  ])
})

test('no creator-only action ever shows on someone else\'s reel', () => {
  const got = ids({ canDownload: true, canRemix: true, isFollowing: true })
  for (const id of CREATOR_IDS) assert.ok(!got.includes(id), id)
  assert.ok(got.includes('download') && got.includes('remix') && got.includes('unfollow'))
})

test('a signed-out viewer gets no account actions, but can still copy, watch and report', () => {
  const got = ids({ signedIn: false, hasFeedback: false })
  for (const id of ['sendMessage', 'addToStory', 'saveToCollection', 'notInterested', 'block', 'muteCreator', 'unfollow']) {
    assert.ok(!got.includes(id), id)
  }
  for (const id of ['copyLink', 'share', 'captions', 'speed', 'report', 'details']) assert.ok(got.includes(id), id)
})

test('the creator\'s own reel: creator tools, no feed or safety actions, delete is last and destructive', () => {
  const plan = reelMenuPlan({ ...base, isMine: true })
  const got = plan.map(e => e.id)
  for (const id of ['insights', 'editCaption', 'whoCanComment', 'allowDownloads', 'allowRemix', 'hideLikes', 'pin', 'unpin', 'delete']) {
    assert.ok(got.includes(id), id)
  }
  for (const id of ['notInterested', 'block', 'report', 'muteCreator', 'why', 'unfollow', 'remix']) assert.ok(!got.includes(id), id)
  assert.equal(plan[plan.length - 1].id, 'delete')
  assert.equal(plan[plan.length - 1].destructive, true)
})

test('a held / removed reel offers no sharing, saving or insights', () => {
  const got = ids({ held: true, isMine: true })
  for (const id of ['share', 'sendMessage', 'addToStory', 'qr', 'saveToCollection', 'insights']) assert.ok(!got.includes(id), id)
  assert.ok(got.includes('copyLink') && got.includes('delete'))
})

test('Translate and Show original swap; no caption means neither', () => {
  assert.ok(ids({}).includes('translate') && !ids({}).includes('showOriginal'))
  assert.ok(ids({ translationShowing: true }).includes('showOriginal'))
  assert.ok(!ids({ translationShowing: true }).includes('translate'))
  const none = ids({ hasBody: false })
  assert.ok(!none.includes('translate') && !none.includes('showOriginal'))
})

test('picture-in-picture auto toggle only where PiP is supported; block and report are destructive', () => {
  assert.ok(!ids({ pipSupported: false }).includes('pipAuto'))
  const plan = reelMenuPlan(base)
  for (const id of ['block', 'report']) assert.equal(plan.find(e => e.id === id)?.destructive, true, id)
  assert.equal(new Set(plan.map(e => e.id)).size, plan.length, 'no duplicate ids')
})

test('post actions: the owner\'s reel menu opens with Edit and ends with Delete; others and guests get neither', () => {
  const mine = reelMenuPlan({ ...base, isMine: true }).map(e => e.id)
  assert.equal(mine[0], 'editCaption')
  assert.equal(mine[mine.length - 1], 'delete')
  assert.equal(mine.filter(i => i === 'editCaption').length, 1)
  /* the server says no (admin takedown, held): the creator tools stay, Edit and Delete go */
  const denied = reelMenuPlan({ ...base, isMine: true, canEdit: false }).map(e => e.id)
  assert.ok(!denied.includes('editCaption') && !denied.includes('delete'))
  for (const f of [{ isMine: false }, { isMine: true, signedIn: false }]) {
    const got = ids(f)
    assert.ok(!got.includes('editCaption') && !got.includes('delete'), JSON.stringify(f))
  }
})
