import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CAMERA_QUIRKS, cameraQuirk } from '../cameraQuirks.ts'
import { planCapture } from '../../lib/imageOrientation.ts'

test('every platform × source × camera has a row; the back camera is never mirrored', () => {
  for (const p of ['ios', 'android', 'web'] as const) for (const s of ['system-photo', 'camera-video'] as const) {
    assert.ok(CAMERA_QUIRKS[`${p}.${s}.front`], `${p}.${s}.front`)
    assert.equal(CAMERA_QUIRKS[`${p}.${s}.back`].libraryMirrored, false, `${p}.${s}.back`)
  }
  assert.equal(Object.keys(CAMERA_QUIRKS).length, 12)
})

test('unknown platform: no mirror assumed', () => {
  assert.equal(cameraQuirk('windows', 'system-photo', 'front').libraryMirrored, false)
})

test('§4.1 result for every row: back never flipped; front saved un-mirrored unless the setting is on', () => {
  for (const [key, q] of Object.entries(CAMERA_QUIRKS)) {
    const facing = key.endsWith('front') ? 'front' : 'back'
    for (const saveMirrored of [false, true]) {
      const { flipHorizontal } = planCapture({ facing, libraryMirrored: q.libraryMirrored, saveMirrored })
      const savedMirrored = q.libraryMirrored !== flipHorizontal
      assert.equal(savedMirrored, facing === 'front' && saveMirrored, `${key} setting=${saveMirrored}`)
    }
  }
})

test('the setting never touches the back camera (acceptance 5)', () => {
  for (const libraryMirrored of [false, true]) {
    const off = planCapture({ facing: 'back', libraryMirrored, saveMirrored: false })
    const on = planCapture({ facing: 'back', libraryMirrored, saveMirrored: true })
    assert.deepEqual(off, on)
  }
})
