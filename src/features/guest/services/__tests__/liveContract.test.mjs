/* The guest client and the view rows against REAL answers of the dev backend (fixtures/live-2026-12-29.json, seed data only).
   The fixtures are what the fake transports of the other tests were guessing at: media `thumbnailUrl`, tags as {tag, displayName},
   relative /api/v1/media/... URLs, tag pages with a header. Run by `npm run test:guest`; the live twin is scripts/guest-contract-check.mjs. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createGuestApi } from '../guestClient.ts'
import { viewPostFrom, personFrom } from '../../lib/adapters.ts'

const F = JSON.parse(readFileSync(new URL('./fixtures/live-2026-12-29.json', import.meta.url), 'utf8'))
const answering = body => createGuestApi({ get: async () => body })
const BASE = 'http://localhost:8080'

test('a real reel: video url, cover, duration, tags with names, author picture all survive', async () => {
  const r = await answering(F.reelsEn).reels({ lang: 'en' })
  assert.equal(r.ok, true)
  assert.equal(r.value.items.length, F.reelsEn.items.length)
  assert.equal(r.value.next, F.reelsEn.next)
  const p = r.value.items[0]
  assert.equal(p.kind, 'reel')
  assert.match(p.media[0].url, /^\/api\/v1\/media\/media\/.+\/original\.mp4$/)
  assert.match(p.media[0].posterUrl, /\/poster\.jpg$/)
  assert.equal(p.media[0].hlsUrl, null)
  assert.ok(p.media[0].durationMs > 0 && p.media[0].width > 0 && p.media[0].height > 0)
  assert.ok(p.tags.length > 0 && p.tags.every(t => t.tag && t.displayName))
  assert.ok(p.author.displayName && p.author.avatarUrl && p.author.username)
  assert.ok(p.caption.length > 0 && p.publishedAt)
})

test('a real reel becomes the row ReelCard draws: absolute video url, poster on media[0], names and counts', async () => {
  const p = (await answering(F.reelsEn).reels()).value.items[0]
  const row = viewPostFrom(p)
  assert.equal(row.videoUrl, BASE + p.media[0].url)
  assert.equal(row.media[0].type, 'VIDEO'); assert.equal(row.media[0].url, row.videoUrl)
  assert.equal(row.media[0].poster, BASE + p.media[0].posterUrl)
  assert.equal(row.videoHlsUrl, null)
  assert.equal(row._author.profileImage, BASE + p.author.avatarUrl)
  assert.equal(row._author.full, p.author.displayName)
  assert.equal(row.likes, p.likeCount); assert.equal(row.comments, p.commentCount)
  assert.deepEqual(row._viewer.tags, p.tags.map(t => t.displayName))
  assert.deepEqual(row.tagKeys, p.tags.map(t => t.tag))
  assert.equal(row.durationMs, p.media[0].durationMs)
  assert.ok(row.time)
})

test('hlsUrl (the API adds it when the server made an HLS master; none in the seed data, so one is added here) wins in the player pool and stays in media[0].variants', async () => {
  const withHls = { ...F.reelsEn.items[0], media: [{ ...F.reelsEn.items[0].media[0], hlsUrl: '/api/v1/media/media/x/master.m3u8' }] }
  const p = (await answering({ items: [withHls], next: null }).reels()).value.items[0]
  const row = viewPostFrom(p)
  assert.equal(row.videoHlsUrl, BASE + '/api/v1/media/media/x/master.m3u8')
  assert.equal(row.media[0].variants.hls, row.videoHlsUrl)
  assert.equal(row.videoUrl, BASE + p.media[0].url, 'the progressive file stays the fallback')
})

test('a Kurdish (ckb) reel and a text post and an image post all map', async () => {
  const ckb = (await answering(F.reelsCkb).reels({ lang: 'ckb' })).value.items[0]
  assert.equal(ckb.language, 'ckb'); assert.ok(ckb.caption && ckb.author.displayName)
  const text = (await answering(F.textPost).post('x')).value
  assert.deepEqual(text.media, []); assert.ok(text.caption)
  const trow = viewPostFrom(text)
  assert.equal(trow.type, 'TEXT'); assert.deepEqual(trow.media, []); assert.equal(trow.body, text.caption)
  const img = (await answering(F.imagePost).post('x')).value
  const irow = viewPostFrom(img)
  assert.equal(irow.type, 'IMAGE'); assert.equal(irow.media[0].url, BASE + img.media[0].url); assert.equal(irow.media[0].type, 'IMAGE')
})

test('a video inside a post (not a reel) keeps its cover as the poster', async () => {
  const reel = F.reelsEn.items[0]
  const asPost = { ...reel, kind: 'post' }
  const row = viewPostFrom((await answering(asPost).post('x')).value)
  assert.equal(row.type, 'VIDEO')
  assert.equal(row.media[0].poster, BASE + reel.media[0].thumbnailUrl)
  assert.equal(row.media[0].url, BASE + reel.media[0].url)
})

test('real comments: body, time, author name and picture', async () => {
  const r = await answering(F.comments).comments('x')
  assert.equal(r.ok, true); assert.equal(r.value.items.length, F.comments.items.length)
  for (const c of r.value.items) { assert.ok(c.body && c.createdAt && c.author.displayName && c.author.avatarUrl) }
  assert.equal(r.value.next, F.comments.next)
})

test('a real profile: all nine fields (indexable is dropped), real counts', async () => {
  const r = await answering(F.profile).profile('x')
  assert.equal(r.ok, true)
  assert.deepEqual(Object.keys(r.value).sort(), ['avatarUrl', 'bio', 'displayName', 'followersCount', 'followingCount', 'id', 'postsCount', 'username', 'verified'])
  assert.ok(r.value.bio && r.value.avatarUrl && r.value.postsCount >= 0)
  assert.equal(r.value.followersCount, F.profile.followersCount)
})

test('real profile posts, people search, popular (empty, no `next` key) and tag search', async () => {
  const pp = await answering(F.profilePosts).profilePosts('x')
  assert.equal(pp.value.items.length, F.profilePosts.items.length)
  const su = await answering(F.searchUsers).searchPeople('dya')
  assert.ok(su.value.items.length > 0); assert.equal(su.value.next, null)
  assert.ok(su.value.items.every(a => a.displayName && a.username))
  assert.equal(personFrom(su.value.items[0]).avatar, BASE + F.searchUsers.items[0].avatarUrl)
  const pop = await answering(F.popularEmpty).popularPeople()
  assert.deepEqual(pop.value, { items: [], next: null })
  const st = await answering(F.searchTags).searchTags('ist')
  assert.ok(st.value.items.every(t => t.tag && t.displayName && t.postCount > 0)); assert.equal(st.value.next, null)
})

test('trending tags keep their written name; the tag page keeps its header and posts', async () => {
  const tr = await answering(F.trending).trendingTags()
  assert.ok(tr.value.items.length > 0 && tr.value.items.every(t => t.tag && t.displayName && typeof t.postCount === 'number'))
  const tp = await answering(F.tagPage).tag('istanbul')
  assert.equal(tp.ok, true)
  assert.equal(tp.value.tag, 'istanbul'); assert.equal(tp.value.displayName, 'İstanbul'); assert.equal(tp.value.postCount, F.tagPage.postCount)
  assert.equal(tp.value.items.length, F.tagPage.items.length); assert.equal(tp.value.next, F.tagPage.next)
  assert.ok(tp.value.items.every(p => p.tags.some(t => t.tag === 'istanbul')))
})

test('the real 404 body is not_available', async () => {
  const e = Object.assign(new Error('x'), { status: 404, body: { status: 404, error: 'not_found' } })
  const r = await createGuestApi({ get: async () => { throw e } }).post('00000000-0000-0000-0000-000000000000')
  assert.deepEqual(r, { ok: false, failure: { kind: 'not_available' } })
})
