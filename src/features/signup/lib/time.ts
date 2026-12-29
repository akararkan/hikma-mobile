/* Wait times the screens show. Pure. */
import type { SignupCountKey } from './strings.ts'

/** 90 000 ms → { key: minutes, count: 2 } (rounds UP, so "try again in 1 minute" is never early). At least 1 second. */
export function waitParts(ms: number): { readonly key: SignupCountKey; readonly count: number } {
  const s = Math.max(1, Math.ceil((Number.isFinite(ms) ? ms : 0) / 1000))
  if (s < 60) return { key: 'signup.wait.seconds', count: s }
  const m = Math.ceil(s / 60)
  if (m < 60) return { key: 'signup.wait.minutes', count: m }
  return { key: 'signup.wait.hours', count: Math.ceil(m / 60) }
}

/** 65 000 ms → "1:05". Digits are Latin on purpose (a timer, read by eye). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil((Number.isFinite(ms) ? ms : 0) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
