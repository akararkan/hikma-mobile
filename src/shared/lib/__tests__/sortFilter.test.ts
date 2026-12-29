import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SURFACES, normalize, isDefault, activeCount, toQuery, fromQuery, filterHash, RequestGate } from '../sortFilter.ts';

test('defaults: comments are relevant first, activity is newest first', () => {
  assert.equal(normalize('comments', {}).sort, 'relevant');
  assert.equal(normalize('activity', {}).sort, 'newest');
  assert.equal(normalize('comments', null).filters['scope'], 'all');
  assert.equal(normalize('activity', undefined).filters['type'], 'all');
});
test('all three sorts are accepted on both surfaces', () => {
  for (const s of ['newest', 'relevant', 'oldest'] as const) {
    assert.equal(normalize('comments', { sort: s }).sort, s);
    assert.equal(normalize('activity', { sort: s }).sort, s);
  }
  assert.deepEqual([...SURFACES.comments.sorts].sort(), ['newest', 'oldest', 'relevant']);
});
test('invalid sort, filter and types fall back to defaults and never throw', () => {
  const s = normalize('comments', { sort: 'hot', scope: 'everyone' });
  assert.equal(s.sort, 'relevant'); assert.equal(s.filters['scope'], 'all');
  assert.equal(normalize('comments', { sort: 5 as unknown as string }).sort, 'relevant');
  assert.equal(normalize('activity', { type: ['reel'] as unknown as string }).filters['type'], 'all');
});
test('dates: both valid and in order, or both dropped', () => {
  assert.deepEqual([normalize('activity', { from: '2026-12-01', to: '2026-12-24' }).from, normalize('activity', { from: '2026-12-01', to: '2026-12-24' }).to], ['2026-12-01', '2026-12-24']);
  assert.equal(normalize('activity', { from: '2026-12-24', to: '2026-12-01' }).from, null);
  assert.equal(normalize('activity', { from: '2026-02-30', to: '2026-03-01' }).from, null);
  assert.equal(normalize('activity', { from: '2026-12-01' }).from, null);
  assert.equal(normalize('activity', { from: 'yesterday', to: 'today' }).to, null);
  assert.equal(normalize('comments', { from: '2026-12-01', to: '2026-12-24' }).from, null);   // comments have no dates
});
test('isDefault and activeCount', () => {
  const d = normalize('activity', {});
  assert.equal(isDefault('activity', d), true); assert.equal(activeCount('activity', d), 0);
  const s = normalize('activity', { type: 'reel', from: '2026-12-01', to: '2026-12-02', sort: 'oldest' });
  assert.equal(isDefault('activity', s), false);
  assert.equal(activeCount('activity', s), 2);                 // type + dates; the sort is not counted
  assert.equal(activeCount('activity', normalize('activity', { sort: 'oldest' })), 0);
  assert.equal(isDefault('activity', normalize('activity', { sort: 'oldest' })), false);
  assert.equal(activeCount('comments', normalize('comments', { scope: 'mine' })), 1);
});
test('toQuery: defaults are omitted, order is fixed, same state = same text', () => {
  assert.equal(toQuery('comments', normalize('comments', {})), '');
  assert.equal(toQuery('comments', normalize('comments', { sort: 'newest' })), 'sort=newest');
  assert.equal(toQuery('comments', normalize('comments', { scope: 'following', sort: 'oldest' })), 'scope=following&sort=oldest');
  const a = normalize('activity', { to: '2026-12-24', from: '2026-12-01', sort: 'oldest', type: 'reel' });
  const b = normalize('activity', { type: 'reel', sort: 'oldest', from: '2026-12-01', to: '2026-12-24' });
  assert.equal(toQuery('activity', a), toQuery('activity', b));
  assert.equal(toQuery('activity', a), 'type=reel&from=2026-12-01&to=2026-12-24&sort=oldest');
});
test('query round trip for every combination', () => {
  for (const sort of ['newest', 'relevant', 'oldest'] as const)
    for (const type of SURFACES.activity.filters.type)
      for (const dates of [false, true]) {
        const s = normalize('activity', { sort, type, ...(dates ? { from: '2026-12-01', to: '2026-12-24' } : {}) });
        assert.deepEqual(fromQuery('activity', toQuery('activity', s)), s);
      }
});
test('fromQuery: hostile and broken input is safe; first repeated key wins', () => {
  assert.equal(fromQuery('comments', '?sort=oldest&sort=newest').sort, 'oldest');
  assert.equal(fromQuery('comments', 'sort=%E0%A4%A').sort, 'relevant');
  assert.equal(fromQuery('comments', 'scope=all%26sort%3Dnewest').sort, 'relevant');
  assert.equal(fromQuery('comments', '&&=&x').sort, 'relevant');
  assert.equal(fromQuery('comments', '__proto__=x&constructor=y').sort, 'relevant');
});
test('filterHash: changes with filters and dates, not with the sort', () => {
  const base = normalize('activity', {});
  assert.equal(filterHash('activity', base), filterHash('activity', normalize('activity', { sort: 'oldest' })));
  assert.notEqual(filterHash('activity', base), filterHash('activity', normalize('activity', { type: 'reel' })));
  assert.notEqual(filterHash('activity', base), filterHash('activity', normalize('activity', { from: '2026-12-01', to: '2026-12-02' })));
  assert.match(filterHash('activity', base), /^[0-9a-f]{8}$/);
});
test('RequestGate: only the newest request counts; invalidate makes all stale', () => {
  const g = new RequestGate();
  const a = g.next(); const b = g.next();
  assert.equal(g.isCurrent(a), false); assert.equal(g.isCurrent(b), true);
  g.invalidate(); assert.equal(g.isCurrent(b), false);
});
test('allowed sorts: a tab without relevance never ends up on relevant', () => {
  const tab = ['newest', 'oldest'] as const;
  assert.equal(normalize('activity', { sort: 'relevant' }, tab).sort, 'newest');
  assert.equal(normalize('activity', { sort: 'oldest' }, tab).sort, 'oldest');
  assert.equal(normalize('activity', {}, tab).sort, 'newest');
  assert.equal(fromQuery('activity', 'sort=relevant', tab).sort, 'newest');
  // the comments default is relevant; if relevant is not allowed, the first allowed sort in the list is used
  assert.equal(normalize('comments', {}, tab).sort, 'newest');
  assert.equal(normalize('comments', { sort: 'relevant' }, ['relevant']).sort, 'relevant');
  assert.equal(normalize('comments', { sort: 'newest' }, ['relevant']).sort, 'relevant');
  assert.equal(normalize('activity', { sort: 'relevant' }).sort, 'relevant');   // no restriction given
});
