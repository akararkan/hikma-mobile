// Reels v2 extras helpers (REELS_VIEWER.md "v2 extras"). Run: node --test src/features/reels/lib/
import test from 'node:test'
import assert from 'node:assert/strict'
import { remixAudioOptions, remixMaxSeconds } from '../remix.ts'
import { awaitDownloadUrl, MAX_WAIT_MS } from '../download.ts'
import { REEL_TEXT } from '../viewerStrings.ts'
import { canDownloadOf, canRemixOf, dataSaverUrlOf, viewerOf } from '../../components/viewerFields.ts'

test('remix sound choices come in a fixed order, labelled in every language', () => {
  for (const lang of ['en', 'ar', 'ckb', 'kmr']) {
    const opts = remixAudioOptions(REEL_TEXT[lang])
    assert.deepEqual(opts.map(o => o.value), ['ORIGINAL', 'MINE', 'BOTH'])
    for (const o of opts) assert.ok(o.label && o.label.trim(), `${lang}.${o.value}`)
  }
})

test('remix clip length follows the original, with a fallback', () => {
  assert.equal(remixMaxSeconds(21_400), 21)
  assert.equal(remixMaxSeconds(300), 1)
  assert.equal(remixMaxSeconds(null), 90)
  assert.equal(remixMaxSeconds(0, 60), 60)
  assert.equal(remixMaxSeconds(Number.NaN), 90)
})

const post = v => ({ id: 'r1', _viewer: v })

test('data saver plays the server rendition, else the lowest rung, else the master', () => {
  assert.equal(dataSaverUrlOf(post({ dataSaverUrl: 'https://x/480/index.m3u8', renditions: [] })), 'https://x/480/index.m3u8')
  assert.equal(dataSaverUrlOf(post({ renditions: [{ rung: 360, hlsUrl: 'https://x/360.m3u8' }, { rung: 720, hlsUrl: 'https://x/720.m3u8' }] })), 'https://x/360.m3u8')
  assert.equal(dataSaverUrlOf(post({ renditions: [{ rung: 480, hlsUrl: null, mp4Url: 'https://x/480.mp4' }] })), 'https://x/480.mp4')
  assert.equal(dataSaverUrlOf(post(null)), null)
  assert.equal(dataSaverUrlOf(null), null)
})

test('download and remix are offered only on an explicit server yes (default OFF)', () => {
  assert.equal(canDownloadOf(post({ permissions: { download: true } })), true)
  assert.equal(canDownloadOf(post({ permissions: { download: false } })), false)
  assert.equal(canDownloadOf(post({ permissions: {} })), false)
  assert.equal(canDownloadOf(post(null)), false)
  assert.equal(canRemixOf(post({ permissions: { remix: true } })), true)
  assert.equal(canRemixOf(post({ permissions: { remix: 'yes' } })), false)
})

test('viewerOf fills the v2 defaults on older rows', () => {
  const v = viewerOf(post({ handle: 'sara' }))
  assert.deepEqual(v.renditions, [])
  assert.equal(v.remixOf, null)
  assert.equal(v.dataSaverUrl, null)
})


test('download polling: READY resolves the url, FAILED and timeouts throw', async () => {
  let t = 0
  const now = () => t
  const wait = async ms => { t += ms }
  const seq = [{ status: 'PENDING', url: null }, { status: 'PENDING', url: null }, { status: 'READY', url: 'https://x/r.mp4' }]
  let i = 0
  assert.equal(await awaitDownloadUrl('r1', async () => seq[i++], undefined, now, wait), 'https://x/r.mp4')
  assert.equal(i, 3)
  await assert.rejects(awaitDownloadUrl('r1', async () => ({ status: 'FAILED', url: null }), undefined, now, wait), { code: 'DOWNLOAD_FAILED' })
  t = 0
  await assert.rejects(awaitDownloadUrl('r1', async () => ({ status: 'PENDING', url: null }), undefined, now, wait), { code: 'DOWNLOAD_TIMEOUT' })
  assert.ok(t > MAX_WAIT_MS)
  // An already-READY first answer needs no read at all.
  assert.equal(await awaitDownloadUrl('r1', async () => { throw new Error('no read') }, { status: 'READY', url: 'u' }, now, wait), 'u')
})
