// Voice waveform parsing. Run: node --test src/features/media/lib/__tests__/
import test from 'node:test'
import assert from 'node:assert/strict'
import { base64Bytes, waveformBars, waveformSamples } from '../waveform.ts'

const b64 = bytes => Buffer.from(bytes).toString('base64')

test('Base64 from the server decodes to the real bytes (0–255), including the padded tail', () => {
  const bytes = [0, 12, 255, 128, 64, 7, 200]
  assert.deepEqual(base64Bytes(b64(bytes)), bytes)
  assert.deepEqual(waveformSamples(b64(bytes)), bytes)
})

test('64 server peaks become bars that follow the voice: the loudest bucket is the tallest bar', () => {
  const peaks = Array.from({ length: 64 }, (_, i) => (i === 40 ? 250 : 20))
  const bars = waveformBars(b64(peaks), 32)
  assert.equal(bars.length, 32)
  assert.equal(bars.indexOf(Math.max(...bars)), 20)        // bucket 40 of 64 lands in bar 20 of 32
  assert.ok(bars.every(b => b >= 0.15 && b <= 1))
})

test('the recorder’s base-36 packing still parses', () => {
  assert.deepEqual(waveformSamples('0az9'), [0, 10, 35, 9])
})

test('a comma list and an array still parse', () => {
  assert.deepEqual(waveformSamples('1,2, 3,x'), [1, 2, 3])
  assert.deepEqual(waveformSamples([4, '5', 'y']), [4, 5])
})

test('nothing usable gives null, so the bubble falls back to its placeholder shape', () => {
  assert.equal(waveformBars('', 32), null)
  assert.equal(waveformBars(null, 32), null)
  assert.equal(waveformBars('ab', 32), null)
})

test('lowercase-only text is never mistaken for Base64', () => {
  assert.deepEqual(waveformSamples('abcd'), [10, 11, 12, 13])
})
