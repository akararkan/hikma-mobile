/// <reference types="node" />
// docs/media/BRIEF.md Appendix B — the 16 tests, unchanged except the import path.
// Run: node --test src/shared/lib/__tests__/mediaIndicator.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_MEDIA_FOR_DOTS, shouldShowDots, dotWindow, pageFromOffset, isViewerOpenable, viewerStartIndex,
  type MediaItem,
} from '../mediaIndicator.ts';

test('default minimum is 2', () => assert.equal(MIN_MEDIA_FOR_DOTS, 2));

test('shouldShowDots: 0 and 1 never; 2 and more yes (default)', () => {
  assert.equal(shouldShowDots(0), false);
  assert.equal(shouldShowDots(1), false);
  assert.equal(shouldShowDots(2), true);
  assert.equal(shouldShowDots(3), true);
  assert.equal(shouldShowDots(10), true);
});
test('shouldShowDots: owner can raise the minimum to 3 (literal reading)', () => {
  assert.equal(shouldShowDots(2, 3), false);
  assert.equal(shouldShowDots(3, 3), true);
});
test('shouldShowDots: bad input is false', () => {
  assert.equal(shouldShowDots(NaN), false);
  assert.equal(shouldShowDots(2.5), false);
  assert.equal(shouldShowDots(-1), false);
  assert.equal(shouldShowDots(5, 1), false); // a minimum below 2 is refused
});

test('dotWindow: few items show all, only active is marked', () => {
  const d = dotWindow(3, 1);
  assert.equal(d.length, 3);
  assert.deepEqual(d.map(x => x.active), [false, true, false]);
  assert.ok(d.every(x => x.size === 'full'));
});
test('dotWindow: exactly maxVisible shows all full', () => {
  const d = dotWindow(5, 4);
  assert.equal(d.length, 5);
  assert.ok(d.every(x => x.size === 'full'));
});
test('dotWindow: many items at the start shrink the end only', () => {
  const d = dotWindow(10, 0);
  assert.equal(d.length, 5);
  assert.deepEqual(d.map(x => x.index), [0, 1, 2, 3, 4]);
  assert.deepEqual(d.map(x => x.size), ['full', 'full', 'full', 'medium', 'small']);
});
test('dotWindow: middle shrinks both edges', () => {
  const d = dotWindow(10, 5);
  assert.deepEqual(d.map(x => x.index), [3, 4, 5, 6, 7]);
  assert.deepEqual(d.map(x => x.size), ['small', 'medium', 'full', 'medium', 'small']);
  assert.equal(d.filter(x => x.active).length, 1);
});
test('dotWindow: end of a long list shrinks the start only', () => {
  const d = dotWindow(10, 9);
  assert.deepEqual(d.map(x => x.index), [5, 6, 7, 8, 9]);
  assert.deepEqual(d.map(x => x.size), ['small', 'medium', 'full', 'full', 'full']);
});
test('dotWindow: active always inside window and full, for every position', () => {
  for (let n = 2; n <= 12; n++) for (let a = 0; a < n; a++) {
    const d = dotWindow(n, a);
    const act = d.filter(x => x.active);
    assert.equal(act.length, 1, `n=${n} a=${a}`);
    assert.equal(act[0]!.index, a);
    assert.equal(act[0]!.size, 'full');
    assert.ok(d.length <= 5);
  }
});
test('dotWindow: out-of-range and bad input are clamped', () => {
  assert.equal(dotWindow(4, 99).find(x => x.active)!.index, 3);
  assert.equal(dotWindow(4, -5).find(x => x.active)!.index, 0);
  assert.equal(dotWindow(4, NaN).find(x => x.active)!.index, 0);
  assert.deepEqual(dotWindow(0, 0), []);
  assert.deepEqual(dotWindow(NaN, 0), []);
});
test('dotWindow: maxVisible has a floor of 3', () => {
  assert.equal(dotWindow(10, 5, 1).length, 3);
});

test('pageFromOffset: rounds, clamps, survives zero width', () => {
  assert.equal(pageFromOffset(0, 400, 5), 0);
  assert.equal(pageFromOffset(190, 400, 5), 0);
  assert.equal(pageFromOffset(210, 400, 5), 1);
  assert.equal(pageFromOffset(99999, 400, 5), 4);
  assert.equal(pageFromOffset(-50, 400, 5), 0);
  assert.equal(pageFromOffset(100, 0, 5), 0);
  assert.equal(pageFromOffset(NaN, 400, 5), 0);
});

test('isViewerOpenable: only approved with an address', () => {
  assert.equal(isViewerOpenable({ kind: 'image', url: 'a', status: 'approved' }), true);
  assert.equal(isViewerOpenable({ kind: 'image', url: 'a', status: 'pending' }), false);
  assert.equal(isViewerOpenable({ kind: 'video', url: 'a', status: 'rejected' }), false);
  assert.equal(isViewerOpenable({ kind: 'image', url: '', status: 'approved' }), false);
  assert.equal(isViewerOpenable({ kind: 'image', url: null, status: 'approved' }), false);
  assert.equal(isViewerOpenable({ kind: 'image', url: 'a' }), false); // unknown status fails closed
});
test('viewerStartIndex: position among openable items; -1 when the tapped one cannot open', () => {
  const items: MediaItem[] = [
    { kind: 'image', url: 'a', status: 'approved' },
    { kind: 'image', url: 'b', status: 'pending' },
    { kind: 'video', url: 'c', status: 'approved' },
  ];
  assert.equal(viewerStartIndex(items, 0), 0);
  assert.equal(viewerStartIndex(items, 2), 1);
  assert.equal(viewerStartIndex(items, 1), -1);
  assert.equal(viewerStartIndex(items, 7), -1);
});

test('dotWindow: with a 3-dot window the active dot stays full even next to a cut edge', () => {
  const d = dotWindow(10, 5, 3);
  assert.deepEqual(d.map(x => x.index), [4, 5, 6]);
  assert.deepEqual(d.map(x => x.size), ['small', 'full', 'small']);
});
