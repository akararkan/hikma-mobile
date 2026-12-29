/* Route inventory + state matrix for the visual runner (docs/ui-audit/REPORT.md §2).
   Tier 1: every phone viewport group, light+dark, en + ckb(RTL) + ar(RTL), max text on two.
   Tier 2: small phone / large phone / tablet, light+dark, en + ckb.
   Dynamic ids come from the mock fixture (src/mocks/http/data.json). */

export const VIEWPORTS = {
  p320: { w: 320, h: 568 }, p360: { w: 360, h: 640 }, p375: { w: 375, h: 667 },
  p390: { w: 390, h: 844 }, p412: { w: 412, h: 915 }, p430: { w: 430, h: 932 },
  l667: { w: 667, h: 375 }, l844: { w: 844, h: 390 }, t768: { w: 768, h: 1024 },
}

export const ROUTES = [
  { tier: 1, name: 'home', path: '/' },
  { tier: 1, name: 'explore', path: '/explore' },
  { tier: 1, name: 'reels', path: '/reels' },
  { tier: 1, name: 'chat', path: '/chat' },
  { tier: 1, name: 'notifications', path: '/notifications' },
  { tier: 1, name: 'profile', path: '/profile' },
  { tier: 1, name: 'settings', path: '/settings' },
  { tier: 1, name: 'compose', path: '/compose' },
  { tier: 1, name: 'research', path: '/research' },
  { tier: 1, name: 'qna', path: '/qna' },
  { tier: 1, name: 'sign-in', path: '/sign-in' },
  { tier: 2, name: 'settings-privacy', path: '/settings/privacy' },
  { tier: 2, name: 'settings-appearance', path: '/settings/appearance' },
  { tier: 2, name: 'settings-language', path: '/settings/language' },
  { tier: 2, name: 'settings-account', path: '/settings/account' },
  { tier: 2, name: 'settings-reels', path: '/settings/reels' },
  { tier: 2, name: 'follow-requests', path: '/settings/privacy/follow-requests' },
  { tier: 2, name: 'saved', path: '/saved' },
  { tier: 2, name: 'tags', path: '/tags' },
  { tier: 2, name: 'search-people', path: '/search/people' },
  { tier: 2, name: 'chat-new-group', path: '/chat/new-group' },
  { tier: 2, name: 'chat-scheduled', path: '/chat/scheduled' },
  { tier: 2, name: 'chat-live-locations', path: '/chat/live-locations' },
  { tier: 2, name: 'chat-preferences', path: '/chat/preferences' },
  { tier: 2, name: 'mentions', path: '/mentions' },
  { tier: 2, name: 'liked', path: '/liked' },
  { tier: 2, name: 'suggestions', path: '/suggestions' },
  { tier: 2, name: 'profile-edit', path: '/profile/edit' },
  { tier: 2, name: 'qna-ask', path: '/qna/ask' },
  { tier: 2, name: 'research-compose', path: '/research/compose' },
  { tier: 2, name: 'not-found', path: '/no-such-page' },
  /* Notifications / Share / Chat style (docs/notifications/MOBILE.md) — run with --only <path> --tier nsc. */
  { tier: 3, name: 'nsc-unavailable', path: '/content-unavailable' },
  { tier: 3, name: 'nsc-notif-prefs', path: '/settings/notifications/preferences' },
  { tier: 3, name: 'nsc-chat-thread', path: '/chat/c-dm-karwan' },
  { tier: 3, name: 'nsc-link-gone', path: '/p/gone12345' },
  { tier: 3, name: 'nsc-share-sheet', path: '/post/p-9/share' },
]

const phones = ['p320', 'p360', 'p375', 'p390', 'p412', 'p430', 'l667', 'l844', 't768']
const cross = (vps, themes, langs, extra = {}) => vps.flatMap(vp => themes.flatMap(theme => langs.map(lang => ({ vp, theme, lang, scale: 'base', ...extra }))))

export const MATRIX = {
  1: () => [
    ...cross(phones, ['light'], ['en']),
    ...cross(['p320', 'p390', 'l844', 't768'], ['dark'], ['en']),
    ...cross(['p320', 'p390', 't768'], ['light', 'dark'], ['ckb', 'ar']),
    ...cross(['p390'], ['light'], ['kmr']),
    ...cross(['p320', 'p390'], ['light'], ['en', 'ckb'], { scale: 'max' }),
  ],
  2: () => [
    ...cross(['p320', 'p430', 't768'], ['light'], ['en', 'ckb']),
    ...cross(['p390'], ['dark'], ['en', 'ckb']),
  ],
  smoke: () => cross(['p390'], ['light'], ['en', 'ckb']),
  /* Shared scaffold (docs/SAFE_AREAS.md): landscape phones + largest text on the smallest phone. */
  scaffold: () => [...cross(['l667', 'l844'], ['light'], ['en', 'ckb']), ...cross(['p320'], ['light'], ['en'], { scale: 'max' })],
  nsc: () => [...cross(['p390', 'p320'], ['light', 'dark'], ['en', 'ckb', 'ar']), ...cross(['p320'], ['light'], ['en'], { scale: 'max' })],
  /* Inbox v2 (task from the coordinator): en + ckb, light + dark, 320 + 390. */
  inbox: () => cross(['p390', 'p320'], ['light', 'dark'], ['en', 'ckb']),
  /* Worst case for overflow / clipping: smallest phone, largest in-app text. */
  stress: () => [...cross(['p320'], ['light'], ['en', 'ckb'], { scale: 'max' }), ...cross(['p320'], ['dark'], ['ar'])],
}
