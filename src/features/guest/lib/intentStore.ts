/* =========================================================
   The intent: what the guest tried to do, kept until they have an
   account (docs/guest/BRIEF.md 4.4).

   - While the gate sheet is open the intent is held IN MEMORY only.
   - "Create account" or "Log in" writes it to secure storage, so it
     survives the code wait (the app can be killed). "Not now" clears it.
   - It lasts 30 minutes (INTENT_TTL_MS).
   - Whatever is read back from storage is HOSTILE INPUT: it goes
     through parseIntent, which rebuilds it field by field and refuses
     a bad shape, an unknown action, a bad return path, a time in the
     future or an expired one. A refused value is deleted.

   A "return only" record covers the gate that opens on an
   account-only SCREEN (no action to perform, only a place to come
   back to). Its return path goes through sanitizeReturnTo.
   ========================================================= */
import { buildIntent, parseIntent, sanitizeReturnTo, INTENT_TTL_MS, type Intent, type Target } from '@nibras/guest-core'
import type { KeyValue } from './keyValue'

const INTENT_KEY = 'nibras.guest.intent'
const SKEW_MS = 60_000

export interface ReturnOnly { readonly v: 1; readonly route: true; readonly returnTo: string; readonly createdAt: number }
export type Pending = { readonly kind: 'intent'; readonly intent: Intent } | { readonly kind: 'return'; readonly returnTo: string }

function parseReturn(raw: unknown, now: number): ReturnOnly | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.v !== 1 || o.route !== true) return null
  if (typeof o.createdAt !== 'number' || !Number.isSafeInteger(o.createdAt)) return null
  if (o.createdAt > now + SKEW_MS || now - o.createdAt > INTENT_TTL_MS) return null
  if (typeof o.returnTo !== 'string' || sanitizeReturnTo(o.returnTo) !== o.returnTo) return null
  return { v: 1, route: true, returnTo: o.returnTo, createdAt: o.createdAt }
}

export function createIntentStore(kv: KeyValue, clock: () => number) {
  let held: Pending | null = null
  const stamp = (p: Pending): ReturnOnly | Intent =>
    p.kind === 'intent' ? p.intent : { v: 1, route: true, returnTo: p.returnTo, createdAt: clock() }

  return {
    /** The gate opened for an action. false = the action or target is not valid (nothing is held). */
    hold(action: string, target: Target | null | undefined, returnTo: unknown): boolean {
      const r = buildIntent(action, target, returnTo, clock())
      if (!r.ok) return false
      held = { kind: 'intent', intent: r.value }
      return true
    },
    /** The gate opened for an account-only screen. */
    holdReturn(returnTo: unknown): void { held = { kind: 'return', returnTo: sanitizeReturnTo(returnTo) } },
    /** "Create account" or "Log in" was tapped: write what is held to secure storage. */
    persist(): void {
      if (!held) return
      try { kv.set(INTENT_KEY, JSON.stringify(stamp(held))) } catch { /* nothing to resume, which is safe */ }
    },
    /** "Not now", or the work is done: forget it everywhere. */
    clear(): void { held = null; kv.remove(INTENT_KEY) },
    /** What to finish after sign-up or log-in: the held value, else the stored one (hostile input, parsed again). Null = nothing valid. */
    read(): Pending | null {
      const now = clock()
      if (held?.kind === 'intent') {
        const again = parseIntent(held.intent, now)
        if (again.ok) return { kind: 'intent', intent: again.value }
      } else if (held?.kind === 'return') {
        const again = parseReturn({ v: 1, route: true, returnTo: held.returnTo, createdAt: now }, now)
        if (again) return { kind: 'return', returnTo: again.returnTo }
      }
      const stored = kv.get(INTENT_KEY)
      if (!stored) return null
      let raw: unknown
      try { raw = JSON.parse(stored) } catch { kv.remove(INTENT_KEY); return null }
      const intent = parseIntent(raw, now)
      if (intent.ok) return { kind: 'intent', intent: intent.value }
      const ret = parseReturn(raw, now)
      if (ret) return { kind: 'return', returnTo: ret.returnTo }
      kv.remove(INTENT_KEY)
      return null
    },
  }
}
