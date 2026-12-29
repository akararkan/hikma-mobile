/* Guest API contract check: LIVE, read-only (GET only).

   Fetches every public endpoint of the owner's dev backend, runs each answer through the REAL guest client
   (src/features/guest/services/guestClient.ts) and the REAL view-row code (lib/adapters.ts, which calls the
   signed-in feed adapters in src/shared/api/adapters.js), and reports every field a screen needs that ends up
   null / undefined / empty. Also checks the share-link round trip (GET /posts/{id}/share-link, GET /links/{token}).

     node scripts/guest-contract-check.mjs                 # check
     node scripts/guest-contract-check.mjs --record FILE   # also write the raw answers (trimmed) as a fixtures file

   Env: GUEST_API_BASE (default http://localhost:8080). Never starts a server, never sends a body, never an
   Authorization header; no guest id is sent (the stricter per-IP limit applies, so calls are paced). Nothing
   about the answers is stored unless --record is given. Exit code 1 when a needed field is missing. */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import './guest-test-hooks.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const base = (process.env.GUEST_API_BASE || 'http://localhost:8080').replace(/\/$/, '')
const recordAt = process.argv.includes('--record') ? process.argv[process.argv.indexOf('--record') + 1] : null
const src = p => resolve(root, 'src', p)

const { createGuestApi } = await import(src('features/guest/services/guestClient.ts'))
const { viewPostFrom, personFrom } = await import(src('features/guest/lib/adapters.ts'))
const { publicPath, anonHeaders } = await import(src('shared/api/anon.ts'))
const { resolutionFromLink } = await import(src('features/share/lib/contract.ts'))
const { parseIncomingLink, resolutionHref } = await import(src('features/share/lib/linkParse.ts'))
const { publicLink } = await import(src('features/guest/lib/publicLink.ts'))
const adapters = await import(src('shared/api/adapters.js'))

/* ---------- transport: the same contract as services/guestApi.js (anon: no credentials), over plain fetch ---------- */
const raw = {}                      // path (no query) -> first raw answer, for --record
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function getJson(url, headers = {}, tries = 0) {
  const res = await fetch(url, { method: 'GET', headers: anonHeaders({ Accept: 'application/json', ...headers }, undefined), credentials: 'omit' })
  if (res.status === 429 && tries < 2) {
    const wait = Math.min(65, Number(res.headers.get('retry-after')) || 10)
    console.log(`  (429, waiting ${wait}s)`)
    await sleep(wait * 1000)
    return getJson(url, headers, tries + 1)
  }
  const text = await res.text()
  let body = null
  try { body = text ? JSON.parse(text) : null } catch { /* not json */ }
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; e.body = body; const ra = Number(res.headers.get('retry-after')); if (ra) e.retryAfterSeconds = ra; throw e }
  return body
}
const transport = {
  async get(path, query) {
    const q = Object.entries(query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')
    const full = publicPath(path)
    await sleep(120)                                           // pace: 40 page calls a minute are allowed without a guest id
    const body = await getJson(`${base}${full}${q ? `?${q}` : ''}`)
    raw[`${full}${q ? `?${q}` : ''}`] = body
    return body
  },
}
const api = createGuestApi(transport)

/* ---------- reporting ---------- */
const problems = []
const notes = []
let checks = 0
const blank = v => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v)) || (Array.isArray(v) && v.length === 0)
function need(where, field, v) { checks++; if (blank(v)) problems.push(`${where}: ${field} is ${v === '' ? 'empty' : Array.isArray(v) ? 'an empty list' : String(v)}`) }
function want(where, cond, what) { checks++; if (!cond) problems.push(`${where}: ${what}`) }
function note(s) { notes.push(s) }
const absolute = u => typeof u === 'string' && /^https?:\/\//.test(u)
const section = s => console.log(`\n== ${s}`)

function checkAuthor(where, a, view) {
  need(where, 'author.id', a.id); need(where, 'author.username', a.username); need(where, 'author.displayName', a.displayName)
  need(where, 'author.avatarUrl', a.avatarUrl)
  want(where, typeof a.verified === 'boolean', 'author.verified is not a boolean')
  if (view) { need(where, 'row._author.full', view.full); need(where, 'row._author.profileImage', view.profileImage); want(where, !view.profileImage || absolute(view.profileImage), 'row author picture is not an absolute URL') }
}

function checkPost(where, p, rawItem) {
  need(where, 'id', p.id); want(where, p.kind === 'reel' || p.kind === 'post', `kind is ${p.kind}`)
  need(where, 'caption', p.caption); need(where, 'publishedAt', p.publishedAt)
  want(where, Number.isInteger(p.likeCount) && Number.isInteger(p.commentCount), 'counts are not integers')
  need(where, 'tags', p.tags)
  if (rawItem && Array.isArray(rawItem.tags)) want(where, p.tags.length === rawItem.tags.length, `tags: ${rawItem.tags.length} sent, ${p.tags.length} kept`)
  for (const t of p.tags) { need(where, 'tag.tag', t.tag); need(where, 'tag.displayName', t.displayName) }
  if (rawItem && Array.isArray(rawItem.media)) want(where, p.media.length === rawItem.media.length, `media: ${rawItem.media.length} sent, ${p.media.length} kept`)
  const row = viewPostFrom(p)
  checkAuthor(where, p.author, row._author)
  need(where, 'row.time', row.time); need(where, 'row.likes (number)', typeof row.likes === 'number' ? 1 : null)
  want(where, row.likes === p.likeCount && row.comments === p.commentCount, 'row counts differ from the API counts')
  need(where, 'row._viewer.tags', p.tags.length ? row._viewer.tags : ['n/a'])
  want(where, JSON.stringify(row.tagKeys) === JSON.stringify(p.tags.map(t => t.tag)), 'row.tagKeys are not the canonical tag keys')
  const video = p.media.find(m => m.kind === 'video')
  if (p.kind === 'reel') {
    need(where, 'media (a reel needs a file)', p.media)
    if (video) {
      need(where, 'video.url', video.url); need(where, 'video.durationMs', video.durationMs); need(where, 'video.width', video.width); need(where, 'video.height', video.height)
      need(where, 'video.posterUrl (thumbnailUrl)', video.posterUrl)
      need(where, 'row.videoUrl', row.videoUrl); want(where, absolute(row.videoUrl), `row.videoUrl is not absolute: ${row.videoUrl}`)
      need(where, 'row.media[0].poster (what ReelCard draws)', row.media?.[0]?.poster); want(where, !row.media?.[0]?.poster || absolute(row.media[0].poster), 'row poster is not absolute')
      want(where, row.media?.[0]?.type === 'VIDEO' && row.media[0].url === row.videoUrl, 'row.media[0] is not the video')
      if (video.hlsUrl) want(where, absolute(row.videoHlsUrl) && row.media[0].variants?.hls === row.videoHlsUrl, 'hlsUrl did not reach row.videoHlsUrl / media[0].variants.hls')
      else note(`${where}: no hlsUrl (the progressive file plays)`)
    } else {
      need(where, 'row.media[0].url (photo reel)', row.media?.[0]?.url)
    }
  } else {
    for (const m of p.media) {
      need(where, 'media.url', m.url)
      if (m.kind === 'video') need(where, 'media.posterUrl', m.posterUrl)
    }
    for (const m of row.media) { want(where, !m.url || absolute(m.url), `row media url not absolute: ${m.url}`); if (m.type === 'VIDEO') need(where, 'row media poster', m.poster) }
    if (!p.media.length) note(`${where}: a text post (no media), as sent`)
  }
  return row
}

function checkPage(where, page, rawBody, { expectNext }) {
  want(where, Array.isArray(page.items), 'items missing')
  if (rawBody) want(where, page.items.length === rawBody.items.length, `${rawBody.items.length} rows sent, ${page.items.length} kept (rows were dropped by the mapper)`)
  if (expectNext === true) need(where, 'next (cursor)', page.next)
  if (expectNext === false) want(where, page.next === null, `next is ${page.next}`)
  if (page.items.length === 0) note(`${where}: no rows`)
}

async function call(label, fn) {
  console.log(`- ${label}`)
  const r = await fn()
  if (!r.ok) { problems.push(`${label}: failed ${JSON.stringify(r.failure)}`); return null }
  return r.value
}
const rawOf = (path, q = '') => raw[`/api/v1/public${path}${q}`]

/* ================= reels, per language, and paging ================= */
section('reels')
const seenReels = new Map()
for (const lang of ['ckb', 'ar', 'kmr', 'en', 'all']) {
  const page = await call(`reels lang=${lang}`, () => api.reels({ lang, limit: 10 }))
  if (!page) continue
  checkPage(`reels[${lang}]`, page, rawOf('/reels', `?lang=${lang}&limit=10`), { expectNext: undefined })
  if (!page.items.length) note(`reels[${lang}]: empty list`)
  page.items.forEach((p, i) => { seenReels.set(p.id, p); checkPost(`reels[${lang}][${i}] ${p.id.slice(0, 8)}`, p, rawOf('/reels', `?lang=${lang}&limit=10`)?.items?.[i]) })
}
{
  const first = await call('reels lang=all (page 1, limit 3)', () => api.reels({ lang: 'all', limit: 3 }))
  if (first) {
    need('reels paging', 'next after page 1', first.next)
    if (first.next) {
      const second = await call('reels lang=all (page 2 via next)', () => api.reels({ lang: 'all', limit: 3, cursor: first.next }))
      if (second) {
        need('reels paging', 'page 2 items', second.items)
        const ids = new Set(first.items.map(p => p.id))
        want('reels paging', second.items.every(p => !ids.has(p.id)), 'page 2 repeats a reel of page 1')
        second.items.forEach((p, i) => checkPost(`reels page2[${i}]`, p, null))
      }
    }
  }
}

/* ================= posts, detail, comments ================= */
section('posts')
const posts = await call('posts (popular)', () => api.posts({ limit: 10 }))
let somePost = null
if (posts) {
  checkPage('posts', posts, rawOf('/posts', '?limit=10'), { expectNext: undefined })
  posts.items.forEach((p, i) => checkPost(`posts[${i}] ${p.id.slice(0, 8)}`, p, rawOf('/posts', '?limit=10')?.items?.[i]))
  const kinds = new Set(posts.items.map(p => p.kind + ':' + (p.media[0]?.kind ?? 'none')))
  note(`posts: shapes seen ${[...kinds].join(', ')}`)
  somePost = posts.items.find(p => p.commentCount > 0) ?? posts.items[0] ?? null
}
const aReel = [...seenReels.values()][0] ?? null
if (somePost) {
  const detail = await call(`posts/{id} (a post)`, () => api.post(somePost.id))
  if (detail) checkPost('post detail', detail, rawOf(`/posts/${somePost.id}`))
  const cm = await call('posts/{id}/comments', () => api.comments(somePost.id, { limit: 20 }))
  if (cm) {
    checkPage('comments', cm, rawOf(`/posts/${somePost.id}/comments`, '?limit=20'), { expectNext: undefined })
    need('comments', 'items (the post has commentCount>0)', somePost.commentCount > 0 ? cm.items : ['n/a'])
    cm.items.forEach((c, i) => { const w = `comment[${i}]`; need(w, 'id', c.id); need(w, 'body', c.body); need(w, 'createdAt', c.createdAt); need(w, 'time (timeAgo)', adapters.timeAgo(c.createdAt)); checkAuthor(w, c.author, null) })
  }
}
if (aReel) {
  const detail = await call('posts/{id} (a reel)', () => api.post(aReel.id))
  if (detail) { want('reel detail', detail.kind === 'reel', 'kind is not reel'); checkPost('reel detail', detail, rawOf(`/posts/${aReel.id}`)) }
  const cm = await call('reel comments', () => api.comments(aReel.id, { limit: 5 }))
  if (cm) cm.items.forEach((c, i) => { need(`reel comment[${i}]`, 'body', c.body); need(`reel comment[${i}]`, 'author.displayName', c.author.displayName) })
}

/* ================= profile ================= */
section('profile')
const uname = (aReel ?? somePost)?.author.username
if (uname) {
  const pr = await call('users/{username}', () => api.profile(uname))
  if (pr) {
    for (const f of ['id', 'username', 'displayName', 'avatarUrl', 'bio']) need('profile', f, pr[f])
    want('profile', typeof pr.verified === 'boolean', 'verified is not a boolean')
    want('profile', ['followersCount', 'followingCount', 'postsCount'].every(k => Number.isInteger(pr[k])), 'a count is not an integer')
    const seen = Object.keys(rawOf(`/users/${uname}`) ?? {}).filter(k => !['indexable'].includes(k) && !(k in pr))
    want('profile', seen.length === 0, `fields the API sends and the mapper drops: ${seen.join(', ')}`)
  }
  const pp = await call('users/{username}/posts', () => api.profilePosts(uname, { limit: 5 }))
  if (pp) {
    checkPage('profile posts', pp, rawOf(`/users/${uname}/posts`, '?limit=5'), { expectNext: undefined })
    need('profile posts', 'items', pp.items)
    pp.items.forEach((p, i) => { checkPost(`profile post[${i}]`, p, rawOf(`/users/${uname}/posts`, '?limit=5')?.items?.[i]); want('profile grid tile', !p.media.length || !!(p.media.find(m => m.kind === 'image')?.url ?? p.media.find(m => m.kind === 'video')?.posterUrl), `profile post ${p.id.slice(0, 8)} has no picture for its grid tile`) })
  }
  const miss = await api.profile('no_such_person_xyz')
  want('users/{missing}', !miss.ok && miss.failure.kind === 'not_available', `missing user answered ${JSON.stringify(miss)}`)
}

/* ================= people, tags ================= */
section('people and tags')
const popular = await call('users/popular', () => api.popularPeople({ limit: 10 }))
if (popular) { checkPage('popular', popular, rawOf('/users/popular', '?limit=10'), {}); popular.items.forEach((a, i) => { checkAuthor(`popular[${i}]`, a, personFrom(a) && null); need(`popular[${i}]`, 'personFrom.avatar', personFrom(a).avatar) }); if (!popular.items.length) note('users/popular: empty (the API says it stays empty until the suggestions job has run)') }
const q = (uname ?? 'ma').slice(0, 3)
const su = await call(`search/users?q=${q}`, () => api.searchPeople(q, { limit: 10 }))
if (su) { checkPage('search users', su, rawOf('/search/users', `?q=${q}&limit=10`), {}); need('search users', 'items', su.items); su.items.forEach((a, i) => { checkAuthor(`search user[${i}]`, a, null); want('search user', absolute(personFrom(a).avatar) || !a.avatarUrl, 'avatar not absolute') }) }
const trending = await call('tags/trending', () => api.trendingTags({ limit: 10 }))
let aTag = null
if (trending) {
  checkPage('trending', trending, rawOf('/tags/trending', '?limit=10'), {})
  need('trending', 'items', trending.items)
  trending.items.forEach((t, i) => { need(`trending[${i}]`, 'tag', t.tag); need(`trending[${i}]`, 'displayName', t.displayName); need(`trending[${i}]`, 'postCount', t.postCount) })
  aTag = trending.items[0]?.tag ?? null
}
const tagq = (aTag ?? 'ir').slice(0, 3)
const st = await call(`search/tags?q=${tagq}`, () => api.searchTags(tagq, { limit: 10 }))
if (st) { checkPage('search tags', st, rawOf('/search/tags', `?q=${tagq}&limit=10`), {}); need('search tags', 'items', st.items); st.items.forEach((t, i) => { need(`search tag[${i}]`, 'displayName', t.displayName); need(`search tag[${i}]`, 'postCount', t.postCount) }) }
if (aTag) {
  const tp = await call('tags/{tag}', () => api.tag(aTag, { limit: 5 }))
  if (tp) {
    checkPage('tag page', tp, rawOf(`/tags/${aTag}`, '?limit=5'), {})
    need('tag page', 'items', tp.items); need('tag page', 'tag', tp.tag); need('tag page', 'displayName', tp.displayName); need('tag page', 'postCount', tp.postCount)
    tp.items.forEach((p, i) => checkPost(`tag post[${i}]`, p, rawOf(`/tags/${aTag}`, '?limit=5')?.items?.[i]))
    want('tag page', tp.items.every(p => p.tags.some(t => t.tag === aTag)), 'a post of the tag page does not carry the tag')
  }
}
const noTag = await api.tag('zzzz_no_such_tag')
want('tags/{missing}', !noTag.ok && noTag.failure.kind === 'not_available', `missing tag answered ${JSON.stringify(noTag)}`)

/* ================= 404 and config ================= */
section('missing and config')
const missing = await api.post('00000000-0000-0000-0000-000000000000')
want('posts/{missing id}', !missing.ok && missing.failure.kind === 'not_available', `missing post answered ${JSON.stringify(missing)}`)
const missingComments = await api.comments('00000000-0000-0000-0000-000000000000')
want('comments/{missing id}', !missingComments.ok && missingComments.failure.kind === 'not_available', `missing comments answered ${JSON.stringify(missingComments)}`)
console.log('- app/config')
try {
  const cfg = await getJson(`${base}/api/v1/app/config`)
  want('app/config', cfg?.guestMode === true, `guestMode is ${cfg?.guestMode}`)
} catch (e) { problems.push(`app/config: failed ${e.status ?? e.message}`) }

/* ================= share links ================= */
section('share links')
for (const [label, p] of [['reel', aReel], ['post', somePost]]) {
  if (!p) continue
  console.log(`- ${label}: GET /posts/{id}/share-link then GET /links/{token}`)
  let sl
  try { sl = await getJson(`${base}/api/v1/posts/${encodeURIComponent(p.id)}/share-link`) } catch (e) { problems.push(`share-link(${label}): failed ${e.status ?? e.message}`); continue }
  note(`share-link shape: ${Object.keys(sl).join(', ')}`)
  need(`share-link(${label})`, 'token', sl.token); need(`share-link(${label})`, 'shortUrl', sl.shortUrl)
  const parsed = parseIncomingLink(sl.shortUrl)
  want(`share-link(${label})`, !!parsed && parsed.value === sl.token && parsed.kind === label, `parseIncomingLink(${sl.shortUrl}) = ${JSON.stringify(parsed?.kind)}`)
  let rs
  try { rs = await getJson(`${base}/api/v1/links/${encodeURIComponent(sl.token)}`) } catch (e) { problems.push(`links/{token}(${label}): failed ${e.status ?? e.message}`); continue }
  note(`links/{token} shape: ${Object.keys(rs).join(', ')} summary: ${Object.keys(rs.summary ?? {}).join(', ')}`)
  const res = resolutionFromLink(rs)
  want(`links/{token}(${label})`, res.status === 'ok' && res.id === p.id, `resolution ${JSON.stringify(res)}`)
  want(`links/{token}(${label})`, res.type === (label === 'reel' ? 'REEL' : 'POST'), `type ${res.type}`)
  const href = resolutionHref(res, true).pathname
  want(`links/{token}(${label})`, href === (label === 'reel' ? `/reels/${p.id}` : `/post/${p.id}`), `guest href ${href}`)
  const web = publicLink('https://nibras.example', label === 'reel' ? { kind: 'reel', id: p.id } : { kind: 'post', id: p.id })
  want(`publicLink(${label})`, !!web && web.endsWith(label === 'reel' ? `/reels/${p.id}` : `/p/${p.id}`), `publicLink = ${web}`)
}
if (uname) {
  const link = publicLink('https://nibras.example', { kind: 'profile', username: uname, id: 'x' })
  want('publicLink(profile)', link === `https://nibras.example/u/${uname}`, `publicLink(profile) = ${link} for @${uname}`)
}
try { await getJson(`${base}/api/v1/links/zzzzzzzzzz`); problems.push('links/{unknown}: answered 200') } catch (e) {
  want('links/{unknown}', e.status === 404, `status ${e.status}`)
  const res = resolutionFromLink(null)
  want('links/{unknown}', res.status === 'unavailable', 'resolutionFromLink(null) is not unavailable')
}

/* ================= result ================= */
if (recordAt) {
  writeFileSync(recordAt, JSON.stringify(raw, null, 1))
  console.log(`\nrecorded ${Object.keys(raw).length} raw answers to ${recordAt}`)
}
console.log(`\n${checks} field checks, ${problems.length} problem(s), ${notes.length} note(s)`)
const tally = new Map()
for (const n of notes) { const k = n.replace(/^[^:]*: /, m => (/hlsUrl|text post/.test(n) ? '' : m)); tally.set(k, (tally.get(k) ?? 0) + 1) }
for (const [n, c] of tally) console.log(`  note: ${n}${c > 1 ? `  (x${c})` : ''}`)
for (const p of [...new Set(problems)]) console.log(`  PROBLEM: ${p}`)
process.exit(problems.length ? 1 : 0)
