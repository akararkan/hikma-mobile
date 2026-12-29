// Run with a fixed zone: TZ=America/New_York node --test …  (the npm script sets it)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayStartIso } from '../dayRange.ts'

test('from = local midnight; to = start of the next local day (exclusive)', () => {
  assert.equal(dayStartIso('2026-12-20'), new Date(2026, 11, 20).toISOString())
  assert.equal(dayStartIso('2026-12-20', 1), new Date(2026, 11, 21).toISOString())
  assert.equal(dayStartIso('2026-12-31', 1), new Date(2027, 0, 1).toISOString())
})

test('a DST day is still one whole day (edge case 22)', () => {
  if (process.env.TZ !== 'America/New_York') return            // only meaningful in a zone with DST
  const start = Date.parse(dayStartIso('2026-03-08')), end = Date.parse(dayStartIso('2026-03-08', 1))
  assert.equal((end - start) / 3_600_000, 23)                   // clocks go forward: a 23-hour day
  const s2 = Date.parse(dayStartIso('2026-11-01')), e2 = Date.parse(dayStartIso('2026-11-01', 1))
  assert.equal((e2 - s2) / 3_600_000, 25)
})

test('bad days are refused, not rolled over', () => {
  for (const bad of ['2026-02-30', '2026-13-01', '26-01-01', '', 'x', '2026-1-1']) assert.equal(dayStartIso(bad), null, bad)
})
