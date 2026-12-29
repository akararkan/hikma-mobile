/* =========================================================
   The four ways the gate sheet is asked for, each one keeping
   the intent in memory (never storage) until the person taps
   Create account or Log in:

     openActionGate   a gated action (like, follow, comment, ...)
     openNudgeGate    the soft nudge after N counted reels
     openRouteGate    an account-only screen (a link to /chats, a
                      tab that needs an account)
     openGenericGate  the http safety net saw a 401 with no token

   The return path of an action is the thing it was done on: a reel
   goes back to /reels/:id, a post to /p/:id; anything else goes back
   to the screen the person was on.
   ========================================================= */
import { parseRoute, SAFE_DEFAULT, type GatedAction, type Target } from '@nibras/guest-core'
import { openGate } from './gateBus'
import { intentStore } from './deviceStores'
import { hasGuestKey, type GuestKey } from './strings'

const RE_ID = /^[A-Za-z0-9_-]{1,64}$/

/** Where a gated action returns to, as a core path. `current` is the core path of the screen the person is on. */
export function returnPathFor(target: Target | null, current: string): string {
  if (target && RE_ID.test(target.id)) {
    if (target.kind === 'reel') return parseRoute(`/reels/${target.id}`)?.path ?? SAFE_DEFAULT
    if (target.kind === 'post') return parseRoute(`/p/${target.id}`)?.path ?? SAFE_DEFAULT
  }
  return parseRoute(current)?.path ?? SAFE_DEFAULT
}

export function openActionGate(req: { action: GatedAction; copy: string; target: Target | null }, currentCore: string): boolean {
  const returnTo = returnPathFor(req.target, currentCore)
  const copy: GuestKey = hasGuestKey(req.copy) ? req.copy : 'gate.generic'
  const opened = openGate({ source: 'action', action: req.action, target: req.target, copy, returnTo })
  if (opened && !intentStore.hold(req.action, req.target, returnTo)) intentStore.holdReturn(returnTo)
  return opened
}

export function openNudgeGate(currentCore: string): boolean {
  const returnTo = parseRoute(currentCore)?.path ?? SAFE_DEFAULT
  const opened = openGate({ source: 'nudge', action: null, target: null, copy: 'gate.nudge', returnTo })
  if (opened) intentStore.holdReturn(returnTo)
  return opened
}

export function openRouteGate(returnTo: string): boolean {
  const path = parseRoute(returnTo)?.path ?? SAFE_DEFAULT
  const opened = openGate({ source: 'route', action: null, target: null, copy: 'gate.generic', returnTo: path })
  if (opened) intentStore.holdReturn(path)
  return opened
}

export const openGenericGate = (currentCore: string): boolean => openRouteGate(currentCore)
