import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  previewMirrored, planCapture, exifToOps, isMirroredExif, needsNormalizing, transformedSize, toActions, type Ops,
} from '../imageOrientation.ts';

// A tiny image as rows of cells. cell = "x,y" of where it was stored, so the result tells us where every pixel went.
type Img = string[][];
const make = (w: number, h: number): Img => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => `${x},${y}`));
const flipH = (m: Img): Img => m.map(r => [...r].reverse());
const rotCW = (m: Img): Img => { const h = m.length, w = m[0]!.length; return Array.from({ length: w }, (_, y) => Array.from({ length: h }, (_, x) => m[h - 1 - x]![y]!)); };
const apply = (m: Img, o: Ops): Img => { let r = o.flipH ? flipH(m) : m; for (let i = 0; i < o.rotate / 90; i++) r = rotCW(r); return r; };
// Independent definition from the EXIF standard: where does the pixel stored at (x, y) appear in the upright picture?
const WHERE: Record<number, (x: number, y: number, w: number, h: number) => [number, number]> = {
  1: (x, y) => [x, y],
  2: (x, y, w) => [w - 1 - x, y],
  3: (x, y, w, h) => [w - 1 - x, h - 1 - y],
  4: (x, y, _w, h) => [x, h - 1 - y],
  5: (x, y) => [y, x],
  6: (x, y, _w, h) => [h - 1 - y, x],
  7: (x, y, w, h) => [h - 1 - y, w - 1 - x],
  8: (x, y, w) => [y, w - 1 - x],
};

test('exifToOps matches the EXIF standard for all 8 values on a 3x2 image', () => {
  for (let k = 1; k <= 8; k++) {
    const src = make(3, 2);
    const got = apply(src, exifToOps(k));
    const expected: Img = Array.from({ length: k >= 5 ? 3 : 2 }, () => Array(k >= 5 ? 2 : 3).fill(''));
    for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) {
      const [nx, ny] = WHERE[k]!(x, y, 3, 2);
      expected[ny]![nx] = `${x},${y}`;
    }
    assert.deepEqual(got, expected, `orientation ${k}`);
  }
});
test('exifToOps: unknown, missing and bad values are upright', () => {
  for (const v of [undefined, null, 0, 9, -1, 2.5, NaN] as Array<number | null | undefined>)
    assert.deepEqual(exifToOps(v), { flipH: false, rotate: 0 });
});
test('mirrored values are exactly 2, 4, 5, 7', () => {
  const m = [1, 2, 3, 4, 5, 6, 7, 8].filter(v => isMirroredExif(v));
  assert.deepEqual(m, [2, 4, 5, 7]);
  assert.equal(isMirroredExif(undefined), false);
});
test('needsNormalizing: only value 1 and missing need nothing', () => {
  assert.equal(needsNormalizing(1), false);
  assert.equal(needsNormalizing(undefined), false);
  for (const v of [2, 3, 4, 5, 6, 7, 8]) assert.equal(needsNormalizing(v), true);
});
test('transformedSize swaps for 90 and 270 only', () => {
  assert.deepEqual(transformedSize(4000, 3000, exifToOps(6)), { width: 3000, height: 4000 });
  assert.deepEqual(transformedSize(4000, 3000, exifToOps(8)), { width: 3000, height: 4000 });
  assert.deepEqual(transformedSize(4000, 3000, exifToOps(5)), { width: 3000, height: 4000 });
  assert.deepEqual(transformedSize(4000, 3000, exifToOps(3)), { width: 4000, height: 3000 });
  assert.deepEqual(transformedSize(4000, 3000, exifToOps(2)), { width: 4000, height: 3000 });
});
test('toActions: flip comes first, then rotate; identity is empty', () => {
  assert.deepEqual(toActions(exifToOps(1)), []);
  assert.deepEqual(toActions(exifToOps(2)), [{ flip: 'horizontal' }]);
  assert.deepEqual(toActions(exifToOps(6)), [{ rotate: 90 }]);
  assert.deepEqual(toActions(exifToOps(7)), [{ flip: 'horizontal' }, { rotate: 90 }]);
});

test('preview: only the front camera looks like a mirror', () => {
  assert.equal(previewMirrored('front'), true);
  assert.equal(previewMirrored('back'), false);
});
test('planCapture: default selfie is saved NOT mirrored; back camera is never mirrored', () => {
  // library returns what the sensor saw (not mirrored)
  assert.equal(planCapture({ facing: 'front', libraryMirrored: false, saveMirrored: false }).flipHorizontal, false);
  assert.equal(planCapture({ facing: 'back', libraryMirrored: false, saveMirrored: false }).flipHorizontal, false);
  // library returns a mirrored selfie (the bug): flip it back
  assert.equal(planCapture({ facing: 'front', libraryMirrored: true, saveMirrored: false }).flipHorizontal, true);
  // a back camera that comes out mirrored is also a bug
  assert.equal(planCapture({ facing: 'back', libraryMirrored: true, saveMirrored: false }).flipHorizontal, true);
});
test('planCapture: "save as previewed" mirrors only the front camera', () => {
  assert.equal(planCapture({ facing: 'front', libraryMirrored: false, saveMirrored: true }).flipHorizontal, true);
  assert.equal(planCapture({ facing: 'front', libraryMirrored: true, saveMirrored: true }).flipHorizontal, false);
  // the setting must never touch the back camera
  assert.equal(planCapture({ facing: 'back', libraryMirrored: false, saveMirrored: true }).flipHorizontal, false);
  assert.equal(planCapture({ facing: 'back', libraryMirrored: true, saveMirrored: true }).flipHorizontal, true);
});
