/* =========================================================
   Step 5 helpers: what to check with the server, and what the
   answer means for the screen.

   Pure. signup-core's rules decide what is valid; the server decides
   what is free (taken, reserved and held all read the same).
   ========================================================= */
import { normalizeUsername, seededRandom, usernameCandidates, validateUsername } from '@nibras/signup-core'
import type { UsernameCheck } from '../api/signupApi.ts'
import { usernameMsg, type Msg } from './errors.ts'

export type LocalName =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid'; readonly code: string; readonly msg: Msg }
  | { readonly kind: 'valid'; readonly value: string }

/** The typed text, cleaned as the server will (NFKC, lowercase, one leading "@" dropped), and whether the rules accept it. */
export function localName(raw: string): LocalName {
  if (normalizeUsername(raw).length === 0) return { kind: 'empty' }
  const r = validateUsername(raw)
  return r.ok ? { kind: 'valid', value: r.value } : { kind: 'invalid', code: r.code, msg: usernameMsg(r.code) }
}

/** A repeatable number from a string (a session id), so the same person sees the same first suggestions. */
export function seedOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Up to 7 names for ONE check call: the typed name (when valid) first, then suggestions made from the person's name. */
export function candidatesFor(first: string, last: string | null, typed: string | null, seed: number): string[] {
  const out: string[] = []
  const add = (u: string) => { if (!out.includes(u) && validateUsername(u).ok) out.push(u) }
  if (typed) add(typed)
  for (const c of usernameCandidates(first, last, seededRandom(seed), 30)) { if (out.length >= 7) break; add(c) }
  return out.slice(0, 7)
}

export type NameStatus = 'available' | 'unavailable'
/** The answer for the typed name: unavailable when the server lists it, otherwise available. */
export function statusOf(typed: string, check: UsernameCheck): NameStatus {
  return check.unavailable.some(u => u.username === typed) ? 'unavailable' : 'available'
}
