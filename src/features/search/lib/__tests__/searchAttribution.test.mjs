// Post-click completion attribution. Run: node --test src/features/search/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { SearchAttribution, POST_MIN_DWELL_MS, ATTRIBUTION_TTL_MS } from '../searchAttribution.ts'

const clock = () => { let t = 1_000_000; const f = () => t; f.add = ms => { t += ms }; return f }
const open = (a, id = 'p1', type = 'POST', position = 3) => a.note({ queryId: 'q1', contentType: type, contentId: id, position })

test('a post read long enough becomes one WATCH_COMPLETE attributed to the query and position', () => {
  const now = clock(); const a = new SearchAttribution(now)
  open(a)
  now.add(POST_MIN_DWELL_MS + 500)
  const ev = a.end('p1')
  assert.deepEqual(ev, { queryId: 'q1', contentType: 'POST', contentId: 'p1', position: 3, event: 'WATCH_COMPLETE', dwellMs: POST_MIN_DWELL_MS + 500 })
  assert.equal(a.end('p1'), null, 'consumed: one open yields at most one event')
})

test('a short glance sends nothing (no double-counted click)', () => {
  const now = clock(); const a = new SearchAttribution(now)
  open(a); now.add(2000)
  assert.equal(a.end('p1'), null)
  assert.equal(a.size, 0)
})

test('background time does not count as dwell', () => {
  const now = clock(); const a = new SearchAttribution(now)
  open(a); now.add(3000)
  a.pauseAll(); now.add(60_000); a.resumeAll()
  now.add(2000)
  assert.equal(a.end('p1'), null, '5 s of looking is below the bar even after a minute in the background')
  open(a); now.add(1000); a.pauseAll(); now.add(10_000)
  assert.equal(a.end('p1'), null, 'still paused when the viewer closes')
})

test('a reel counts only when it played to the end, with the watch time it reports', () => {
  const now = clock(); const a = new SearchAttribution(now)
  open(a, 'r1', 'REEL', 0); now.add(30_000)
  assert.equal(a.end('r1', { completed: false, dwellMs: 30_000 }), null)
  open(a, 'r1', 'REEL', 0)
  const ev = a.end('r1', { completed: true, dwellMs: 14_250.4 })
  assert.equal(ev.event, 'WATCH_COMPLETE'); assert.equal(ev.dwellMs, 14250); assert.equal(ev.contentType, 'REEL')
})

test('items not opened from search, unknown types and stale clicks are ignored', () => {
  const now = clock(); const a = new SearchAttribution(now)
  assert.equal(a.end('never'), null)
  a.note({ queryId: 'q', contentType: 'QUESTION', contentId: 'x', position: 0 })
  a.note({ queryId: '', contentType: 'POST', contentId: 'y', position: 0 })
  assert.equal(a.size, 0)
  open(a); now.add(ATTRIBUTION_TTL_MS + 1)
  assert.equal(a.end('p1', { completed: true }), null)
})

test('memory stays bounded', () => {
  const a = new SearchAttribution(clock())
  for (let i = 0; i < 80; i++) open(a, 'p' + i)
  assert.ok(a.size <= 50)
})
