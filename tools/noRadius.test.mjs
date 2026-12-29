import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanText, scanDir } from './noRadius.mjs';

const found = (s) => scanText(s).length;

test('catches React Native radius props', () => {
  assert.equal(found('const s = { borderRadius: 8 }'), 1);
  assert.equal(found('borderTopLeftRadius: 4'), 1);
  assert.equal(found('borderBottomEndRadius: 4'), 1);
});
test('catches CSS and Tailwind', () => {
  assert.equal(found('.a { border-radius: 4px }'), 1);
  assert.equal(found('.a { border-top-left-radius: 4px }'), 1);
  assert.equal(found('<div className="p-2 rounded-lg bg-white">'), 1);
  assert.equal(found('<div className="rounded">'), 1);
  assert.equal(found('<div className="rounded-full">'), 1);
});
test('catches native shapes', () => {
  assert.equal(found('shape = RoundedCornerShape(8.dp)'), 1);
  assert.equal(found('view.layer.cornerRadius = 8'), 1);
  assert.equal(found('.clipShape(Circle())'), 1);
  assert.equal(found('<corners android:radius="4dp"/>'), 1);
  assert.equal(found('clip-path: circle(50%)'), 1);
});
test('does not flag normal words or square styles', () => {
  assert.equal(found('const surrounded = true'), 0);
  assert.equal(found('borderWidth: 1, borderColor: c'), 0);
  assert.equal(found('// radius of the earth in km'), 0);
  assert.equal(found('const r = 6371'), 0);
});
test('same-line radius-ok comment allows one line', () => {
  assert.equal(found('borderRadius: 2 // radius-ok: system sheet'), 0);
});
test('reports the line number', () => {
  const h = scanText('a\nb\nborderRadius: 1');
  assert.equal(h[0].line, 3);
});
test('scanDir walks folders, skips node_modules, honors extensions', () => {
  const d = mkdtempSync(join(tmpdir(), 'nr-'));
  mkdirSync(join(d, 'node_modules')); mkdirSync(join(d, 'src'));
  writeFileSync(join(d, 'node_modules', 'x.ts'), 'borderRadius: 1');
  writeFileSync(join(d, 'src', 'a.tsx'), 'ok\nborderRadius: 1');
  writeFileSync(join(d, 'src', 'b.md'), 'borderRadius: 1');
  writeFileSync(join(d, 'src', 'c.ts'), 'borderWidth: 1');
  const r = scanDir(d);
  assert.equal(r.length, 1);
  assert.ok(r[0].file.endsWith('a.tsx'));
  assert.equal(r[0].line, 2);
});
