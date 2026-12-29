import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exifFacts, mayCarryExif, mustRewrite } from '../exifFacts.ts'

/* Shapes as the picker returns them. iOS: the {Exif} dictionary flattened, GPS copied to GPS<tag>, TIFF merged.
   Android: ExifInterface tag names. Values are made up (no real places). */
const IOS_FRONT = { LensModel: 'iPhone front TrueDepth camera 2.69mm f/1.9', Orientation: 6, GPSLatitude: 1.5, GPSLatitudeRef: 'N' }
const IOS_BACK = { LensModel: 'iPhone back dual wide camera 5.1mm f/1.6', Orientation: 1 }
const ANDROID = { Orientation: '8', GPSLatitude: '1/1,2/1,3/1', Model: 'Phone' }

test('facts: orientation, location yes/no, lens side, and nothing else', () => {
  assert.deepEqual(exifFacts(IOS_FRONT), { orientation: 6, location: true, facing: 'front' })
  assert.deepEqual(exifFacts(IOS_BACK), { orientation: 1, location: false, facing: 'back' })
  assert.deepEqual(exifFacts(ANDROID), { orientation: 8, location: true, facing: null })
  assert.equal(JSON.stringify(exifFacts(IOS_FRONT)).includes('1.5'), false)   // coordinates never copied
})

test('orientation missing, 0, 9 or damaged = upright (edge cases 4, 5)', () => {
  for (const o of [undefined, 0, 9, -1, 2.5, 'x', null]) assert.equal(exifFacts({ Orientation: o })!.orientation, 1)
  for (let o = 1; o <= 8; o++) assert.equal(exifFacts({ Orientation: o })!.orientation, o)
  assert.equal(exifFacts({ '{TIFF}': { Orientation: 3 } })!.orientation, 3)
  assert.equal(exifFacts(null), null)
  assert.equal(exifFacts('nope'), null)
})

test('nested GPS dictionary and empty GPS values', () => {
  assert.equal(exifFacts({ '{GPS}': { Latitude: 1 } })!.location, true)
  assert.equal(exifFacts({ '{GPS}': {} })!.location, false)
  assert.equal(exifFacts({ GPSLatitude: '' })!.location, false)
  assert.equal(exifFacts({ '{Exif}': { LensModel: 'rear camera' } })!.facing, 'back')
})

test('which formats can carry EXIF', () => {
  for (const m of ['image/jpeg', 'image/jpg', 'image/heic', 'image/heif', 'image/webp', 'image/tiff']) assert.equal(mayCarryExif(m, ''), true, m)
  for (const m of ['image/png', 'image/gif', 'video/mp4']) assert.equal(mayCarryExif(m, 'a.jpg'), false, m)
  assert.equal(mayCarryExif('', 'IMG_1.JPG'), true)
  assert.equal(mayCarryExif('', 'a.png'), false)
})

test('re-encode before upload unless known clean (location removed AFTER orientation is applied)', () => {
  assert.equal(mustRewrite('image/jpeg', '', null), true)                                   // unknown: assume it may
  assert.equal(mustRewrite('image/jpeg', '', { orientation: 1, location: true, facing: null }), true)
  assert.equal(mustRewrite('image/jpeg', '', { orientation: 6, location: false, facing: null }), true)
  assert.equal(mustRewrite('image/jpeg', '', { orientation: 1, location: false, facing: 'back' }), false)
  assert.equal(mustRewrite('image/png', '', null), false)
  assert.equal(mustRewrite('image/gif', '', { orientation: 6, location: true, facing: null }), false)
})
