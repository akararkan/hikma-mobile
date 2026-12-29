/* =========================================================
   Create flow routes and steps (spec §3.3) — pure.
   ========================================================= */
import type { DraftKind } from './drafts.ts'

export const POST_STEPS = ['pick', 'edit', 'layout', 'details'] as const
export const REEL_STEPS = ['record', 'edit', 'details'] as const
export const STORY_STEPS = ['camera', 'edit', 'audience'] as const

export const STEPS: Readonly<Record<DraftKind, readonly string[]>> = {
  POST: POST_STEPS, REEL: REEL_STEPS, STORY: STORY_STEPS,
}

const SLUG: Readonly<Record<DraftKind, string>> = { POST: 'post', REEL: 'reel', STORY: 'story' }

export const routeFor = (kind: DraftKind, step: string): string => `/create/${SLUG[kind]}/${step}`

export function stepInfo(kind: DraftKind, step: string): { index: number; total: number } {
  const steps = STEPS[kind]
  const i = steps.indexOf(step)
  return { index: i < 0 ? 1 : i + 1, total: steps.length }
}

export const nextStep = (kind: DraftKind, step: string): string | null => {
  const s = STEPS[kind]; const i = s.indexOf(step)
  return i >= 0 && i < s.length - 1 ? s[i + 1] : null
}
export const prevStep = (kind: DraftKind, step: string): string | null => {
  const s = STEPS[kind]; const i = s.indexOf(step)
  return i > 0 ? s[i - 1] : null
}

/**
 * Deep links: `<scheme>://create/post|story|reel` and https `/create/...`.
 * Returns the in-app route or null. Unknown kinds never navigate.
 */
export function parseCreateLink(url: string): string | null {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/]+\/)?create\/(post|reel|story)(?:\/([a-z]+))?\/?(?:[?#].*)?$/i.exec(url.trim())
  if (!m) return null
  const kind = m[1].toLowerCase() as 'post' | 'reel' | 'story'
  const K = kind.toUpperCase() as DraftKind
  const step = m[2]?.toLowerCase()
  const first = STEPS[K][0]
  return routeFor(K, step && STEPS[K].includes(step) ? step : first)
}

/** `true` while another create flow is already open (one flow at a time, §3.4 rule 4). */
export function conflictingFlow(active: DraftKind | null, wanted: DraftKind): boolean {
  return active != null && active !== wanted
}

/** Picker limits (spec §12 defaults). */
export const MAX_ITEMS = 10
export const MAX_VIDEO_BYTES = 30 * 1024 * 1024    // 31,457,280 — the server's hard cap (video brief)
export const CAPTION_LIMIT = 2200

/** What a freshly picked item needs before it can upload. */
export type ItemHint = 'OK' | 'COMPRESS' | 'TOO_LARGE' | 'TOO_LONG'
export function itemHint(i: { mediaKind: 'IMAGE' | 'VIDEO'; bytes?: number; durationMs?: number }, maxDurationMs = 0): ItemHint {
  if (i.mediaKind !== 'VIDEO') return 'OK'
  if (maxDurationMs > 0 && (i.durationMs ?? 0) > maxDurationMs) return 'TOO_LONG'
  if ((i.bytes ?? 0) > MAX_VIDEO_BYTES) return 'COMPRESS'
  return 'OK'
}

/** Ratio label for the large preview ("4:5", "16:9", or one-decimal fallback). */
export function ratioLabel(width: number, height: number): string {
  if (!(width > 0) || !(height > 0)) return ''
  const r = width / height
  const known: [string, number][] = [['1:1', 1], ['4:5', 0.8], ['3:4', 0.75], ['2:3', 2 / 3], ['9:16', 9 / 16], ['4:3', 4 / 3], ['3:2', 1.5], ['16:9', 16 / 9], ['1.91:1', 1.91]]
  for (const [label, v] of known) if (Math.abs(r - v) / v < 0.02) return label
  return r >= 1 ? `${r.toFixed(2).replace(/\.?0+$/, '')}:1` : `1:${(1 / r).toFixed(2).replace(/\.?0+$/, '')}`
}

/** Reorder helper for the edit step (long-press drag). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list]
  const next = [...list]
  const [x] = next.splice(from, 1)
  next.splice(to, 0, x)
  return next
}
