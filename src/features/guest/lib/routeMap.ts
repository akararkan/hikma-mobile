/* =========================================================
   The two route languages, one table apart.

   packages/guest-core speaks WEB paths (`/p/:id`, `/home`, `/chats`):
   the same table drives the gate, return paths and links on web and
   in the app. expo-router speaks FILE paths (`/post/[id]`,
   `/(app)/(tabs)`). This file is the only place that converts.

     appHrefOfCore('/p/abc')       → '/post/abc'
     coreOfAppPath('/post/abc')    → '/p/abc'
     guestAccess('/chat')          → gate, and the return path '/chats'

   Pure: no router, no React. Everything that arrives from outside
   goes through parseRoute first (it rebuilds the path from validated
   parts), so what comes out of here is never a copy of the input.
   ========================================================= */
import { parseRoute, SAFE_DEFAULT } from '@nibras/guest-core'

const enc = encodeURIComponent
const TABS: Record<string, string> = {
  '/reels': '/(app)/(tabs)/reels',
  '/home': '/(app)/(tabs)',
  '/explore': '/(app)/(tabs)/explore',
  '/chats': '/(app)/(tabs)/chat',
  '/me': '/(app)/(tabs)/profile',
}

/** In-app href for a core route, or null when the input is not a known route. A ?focus= value is kept. */
export function appHrefOfCore(raw: unknown): string | null {
  const r = parseRoute(raw)
  if (!r) return null
  const [base, query] = r.path.split('?')
  const segs = base!.split('/').slice(1).map(s => decodeURIComponent(s))
  const q = query ? `?${query}` : ''
  const head = segs[0]!
  if (segs.length === 1 && TABS[base!]) return `${TABS[base!]}${q}`
  switch (head) {
    case 'reels': return `/reels/${enc(segs[1]!)}${q}`
    case 'p': return `/post/${enc(segs[1]!)}${q}`
    case 'u': return segs.length === 2 ? `/u/${enc(segs[1]!)}${q}` : `/u/${enc(segs[1]!)}`
    case 'tags': return `/tags/${enc(segs[1]!)}`
    case 'search': return TABS['/explore']!
    case 'shop': case 'store': return '/content-unavailable'
    case 'about': return '/settings/about'
    case 'terms': return '/policies/terms'
    case 'privacy': return '/policies/privacy'
    case 'help': return '/help'
    case 'chats': return segs.length === 2 ? `/chat/${enc(segs[1]!)}` : TABS['/chats']!
    case 'activity': return '/activity'
    case 'notifications': return '/notifications'
    case 'settings': return '/settings'
    case 'saved': return '/saved'
    case 'create': return TABS['/home']!
    case 'cart': return TABS['/home']!
    default: return null
  }
}

/** The core path a screen of the app stands for (used as the return path of a gate), or SAFE_DEFAULT. */
export function coreOfAppPath(pathname: unknown): string {
  return classify(pathname).returnTo
}

export type GuestVerdict = 'open' | 'gate' | 'unavailable'
export interface GuestAccess { readonly verdict: GuestVerdict; readonly returnTo: string }

/** Core (web) paths, named once; they are not screen routes. */
export const CORE = { home: '/home', chats: '/chats', me: '/me' } as const

const REELS_ACCOUNT_ONLY = new Set(['author', 'compose', 'remix', 'watched'])

function classify(pathname: unknown): GuestAccess {
  if (typeof pathname !== 'string' || pathname[0] !== '/') return { verdict: 'gate', returnTo: SAFE_DEFAULT }
  const p = pathname.split('?')[0]!.replace(/\/+$/, '') || '/'
  const segs = p.split('/').slice(1).filter(Boolean)
  const open = (core: string): GuestAccess => ({ verdict: 'open', returnTo: parseRoute(core)?.path ?? SAFE_DEFAULT })
  const gate = (core: string): GuestAccess => ({ verdict: 'gate', returnTo: parseRoute(core)?.path ?? SAFE_DEFAULT })
  const id = (i: number): string => { try { return decodeURIComponent(segs[i] ?? '') } catch { return '' } }

  if (segs.length === 0) return open(CORE.home)
  const head = segs[0]!
  switch (head) {
    case 'explore': return segs.length === 1 ? open('/explore') : gate(SAFE_DEFAULT)
    case 'reels':
      if (segs.length === 1) return open('/reels')
      if (REELS_ACCOUNT_ONLY.has(segs[1]!)) return gate(SAFE_DEFAULT)
      if (segs[1] === 'comments') return segs.length === 3 ? open(`/reels/${id(2)}`) : gate(SAFE_DEFAULT)
      return segs.length === 2 ? open(`/reels/${id(1)}`) : gate(SAFE_DEFAULT)
    case 'chat': return segs.length === 1 ? gate(CORE.chats) : gate(`${CORE.chats}/${id(1)}`)
    case 'profile': return gate(CORE.me)
    case 'post': return segs.length === 2 ? open(`/p/${id(1)}`) : gate(`/p/${id(1)}`)
    case 'p': case 'r': return segs.length === 2 ? open(`/p/${id(1)}`) : gate(SAFE_DEFAULT)
    case 'u': return segs.length === 2 ? open(`/u/${id(1)}`) : gate(SAFE_DEFAULT)
    case 'tags': return segs.length === 2 ? open(`/tags/${id(1)}`) : gate(SAFE_DEFAULT)
    case 'policies': case 'help': case 'about': case 'terms': case 'privacy': case 'content-unavailable': return { verdict: 'open', returnTo: SAFE_DEFAULT }
    case 'settings': return segs.length === 2 && segs[1] === 'about' ? { verdict: 'open', returnTo: SAFE_DEFAULT } : gate('/settings')
    case 'shop': case 'store': return { verdict: 'unavailable', returnTo: SAFE_DEFAULT }
    case 'activity': return gate('/activity')
    case 'notifications': return gate('/notifications')
    case 'saved': return gate('/saved')
    case 'create': case 'compose': return gate('/create')
    default: return gate(SAFE_DEFAULT)
  }
}

/** What a guest may open. Anything this table does not name is a gate (fail closed). */
export function guestAccess(pathname: unknown): GuestAccess { return classify(pathname) }
