/* "User A's data is never shown to user B" — the REAL clean-up (src/shared/session/signOutCleanup.ts) over the
   real query client and local cache, with MMKV and the image cache replaced by in-memory stand-ins
   (support/rn-hooks.mjs). Networking brief §4.6, §5.6, acceptance 14, edge 41.
   All names, ids and texts are invented. Run: npm run test:security */
import './support/rn-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.test'
globalThis.__DEV__ = false

const { claimDeviceFor, clearOnSessionExpired, clearOnSignOut, noteSessionOwner, DEVICE_KEEP } = await import('@/shared/session/signOutCleanup.ts')
const { queryClient } = await import('@/shared/query/client')
const { localCache } = await import('@/shared/storage')
const { storage } = await import('@/shared/storage/storage.js')
const { session } = await import('@/shared/api/config.js')
const { on, PRIVATE_DATA_CLEARED } = await import('@/shared/platform/appEvents.js')

const mmkv = globalThis.__mmkv
const images = globalThis.__imageCache
const OWNER = 'nibras.session.owner.v1'
const tick = () => new Promise((r) => setImmediate(r))

/* What user A leaves behind after an ordinary session: the private keys the app really writes (names taken
   from the features that own them), plus a key nobody has classified. */
const PRIVATE_OF_A = {
  'ika:compose-draft': '{"text":"a private thought"}',
  'ika:story:draft': '{"uri":"file:///a.jpg"}',
  'research.compose.draft': '{"title":"unpublished"}',
  'ika:reels:draft': '{}',
  'ika_text_drafts_v1': '{"conv-1":{"body":"unsent message"}}',
  'ika_text_drafts_synced_at': '1',
  'ika_voice_draft_conv-1': '{"uri":"file:///v.m4a"}',
  'ika_voice_played': '["m1"]',
  'ika_attach_draft_conv-1': '[]',
  'ika:search:recents': '["a search"]',
  'research.recentSearches': '["thesis"]',
  'ika_chat_recent_queries': '["someone"]',
  'ika_qna_recent_searches': '["a question"]',
  'ika_inbox_v2:ALL': '[{"title":"A liked your post"}]',
  'ika_chat_prefs_cache': '{"wallpaper":"x"}',
  'ika_media_prefs': '{}',
  'ika_media_tier': 'HIGH',
  'ika:phone-verified': 'true',
  'ika_contacts_digest': 'abc',
  'ika_export_job': '{"id":"job-1"}',
  'ika:story-seen': '["s1"]',
  'ika:story-frames-seen': '{}',
  'ika:my-story-ack': '1',
  'ika:pymk-shown-at': '1',
  'explore_chip_v1': 'fiqh',
  'ika_flwseen_user-a': '["f1"]',
  'ika_own_profile': '{"full":"A Person"}',
  'a_key_added_next_year': 'unknown, therefore private',
}
const DEVICE_LEVEL = {
  'nibras_lang_choice': 'ckb', 'nibras_lang_confirmed': '1', 'ika_prefs_cache': '{"theme":"DARK"}',
  'boot:brand:played': '1', 'ika_chime_muted': '1', 'ika:reels:muted': '1', 'nibras_upload_wifi_only': '1',
  'research.reader.prefs': '{"size":18}', 'ika_push_prompt_v1': '1', 'ika:view:saved': 'grid',
}

function signIn(userId) {
  session.setToken(`token-of-${userId}`); session.setUser({ id: userId })
  return claimDeviceFor(userId)
}
function useTheApp() {
  for (const [k, v] of Object.entries({ ...PRIVATE_OF_A, ...DEVICE_LEVEL })) storage.setItem(k, v)
  queryClient.setQueryData(['feed', 'home'], [{ id: 'p1', text: 'a post only A may see' }])
  queryClient.setQueryData(['settings'], { email: 'a.person@example.test' })
  localCache.set('query-state', { queries: [{ queryKey: ['settings'], state: { data: { email: 'a.person@example.test' } } }] })
  images.memory = 0; images.disk = 0   // count only what happens from here on (the first sign-in already emptied them once)
}
const leftovers = () => Object.keys(PRIVATE_OF_A).filter((k) => mmkv.has(k))
const reset = () => { mmkv.clear(); queryClient.clear(); images.memory = 0; images.disk = 0 }

test('acceptance 14 — voluntary sign-out: everything private leaves, device settings stay', async () => {
  reset()
  assert.equal(signIn('user-a'), 'wiped', 'first sign-in on a device with no owner marker')
  useTheApp()
  let told = 0
  const off = on(PRIVATE_DATA_CLEARED, () => { told += 1 })

  session.clear()            // auth.logout()
  clearOnSignOut()           // AuthContext.signOut()
  off()
  await tick()

  assert.deepEqual(leftovers(), [], 'no private key survived')
  assert.equal(mmkv.has(OWNER), false, 'the owner marker went with the data')
  assert.equal([...mmkv.keys()].some((k) => k.startsWith('ika_cache:') && k !== 'ika_cache:__index'), false, 'the persisted query cache is gone')
  assert.equal(localCache.get('query-state'), null)
  assert.equal(queryClient.getQueryCache().getAll().length, 0, 'the in-memory query cache is empty')
  for (const k of Object.keys(DEVICE_LEVEL)) assert.equal(mmkv.has(k), true, `device setting kept: ${k}`)
  assert.deepEqual([images.memory, images.disk], [1, 1], 'image caches emptied')
  assert.equal(told, 1, 'modules holding a copy in memory were told to drop it')
  assert.equal(JSON.stringify([...mmkv.entries()]).includes('a private thought'), false)
})

test('edge 41 — A signs out, B signs in: nothing of A is on the device when B’s first screen renders', async () => {
  reset()
  signIn('user-a'); useTheApp()
  session.clear(); clearOnSignOut()
  assert.equal(signIn('user-b'), 'wiped')
  assert.deepEqual(leftovers(), [])
  assert.equal(mmkv.get(OWNER), 'user-b')
  assert.equal(JSON.parse(mmkv.get('ika_user')).id, 'user-b', 'B’s own session keys survive the wipe that precedes B’s first render')
  assert.equal(mmkv.get('ika_token'), 'token-of-user-b')
  assert.equal(queryClient.getQueryData(['feed', 'home']), undefined)
  assert.equal(JSON.stringify([...mmkv.entries()]).includes('user-a'), false, 'no key or value mentions A')
})

test('the session EXPIRES: server state leaves, A’s unsent work stays — and only A ever gets it back', async () => {
  reset()
  signIn('user-a'); useTheApp()
  session.clear(); clearOnSessionExpired()          // http.js endSession() → AUTH_EXPIRED
  await tick()
  assert.equal(queryClient.getQueryCache().getAll().length, 0)
  assert.equal(localCache.get('query-state'), null)
  assert.deepEqual([images.memory, images.disk], [1, 1])
  assert.equal(mmkv.get('ika:compose-draft'), PRIVATE_OF_A['ika:compose-draft'], 'the draft is still there')
  assert.equal(mmkv.get(OWNER), 'user-a', '…under A’s name')

  assert.equal(signIn('user-a'), 'kept', 'the same person signs back in')
  assert.equal(mmkv.get('ika_text_drafts_v1'), PRIVATE_OF_A['ika_text_drafts_v1'])
})

test('the session expires and a DIFFERENT account signs in: A’s kept data is wiped before B sees anything', async () => {
  reset()
  signIn('user-a'); useTheApp()
  session.clear(); clearOnSessionExpired()
  let told = 0
  const off = on(PRIVATE_DATA_CLEARED, () => { told += 1 })
  assert.equal(signIn('user-b'), 'wiped')
  off()
  assert.deepEqual(leftovers(), [])
  assert.equal(told, 1)
  assert.equal(mmkv.get(OWNER), 'user-b')
  assert.equal(mmkv.get('nibras_lang_choice'), 'ckb', 'the phone keeps its language')
})

test('an install from before the owner marker keeps its data; a marker that disagrees with the session wipes', () => {
  reset()
  session.setToken('token-of-user-a'); session.setUser({ id: 'user-a' })
  for (const [k, v] of Object.entries(PRIVATE_OF_A)) storage.setItem(k, v)
  noteSessionOwner('user-a')                         // cold start after the update
  assert.equal(mmkv.get(OWNER), 'user-a')
  assert.equal(leftovers().length, Object.keys(PRIVATE_OF_A).length, 'nothing was wiped')
  noteSessionOwner('user-a')
  assert.equal(leftovers().length, Object.keys(PRIVATE_OF_A).length)

  storage.setItem(OWNER, 'user-z')                   // the stores disagree about whose data this is
  noteSessionOwner('user-a')
  assert.deepEqual(leftovers(), [], 'fail closed')
  assert.equal(mmkv.get(OWNER), 'user-a')
  assert.equal(mmkv.get('ika_token'), 'token-of-user-a', 'the live session is not signed out by it')
})

test('account-scoped create drafts and upload queue are kept (owner decision 23) — and are unreadable by another account by key', () => {
  reset()
  signIn('user-a')
  storage.setItem('nibras_drafts_v1:user-a', '[{"id":"d1"}]')
  storage.setItem('nibras_publish_queue_v1:user-a', '{"jobs":{}}')
  session.clear(); clearOnSignOut()
  assert.equal(mmkv.has('nibras_drafts_v1:user-a'), true)
  assert.equal(mmkv.has('nibras_publish_queue_v1:user-a'), true)
  assert.ok(DEVICE_KEEP.prefixes.includes('nibras_drafts_v') && DEVICE_KEEP.prefixes.includes('nibras_publish_queue_v'))
})

test('the keep-list holds no credential and no personal content key', () => {
  for (const k of DEVICE_KEEP.exact) {
    assert.equal(/token$|^ika_token$|refresh|password|secret|ika_user|draft|recent|inbox|profile|contacts/i.test(k) && !/^ika_push_token(_id)?$/.test(k), false, `unexpected key on the keep-list: ${k}`)
  }
  assert.equal(DEVICE_KEEP.exact.includes('ika_token') || DEVICE_KEEP.exact.includes('ika_user'), false)
})
