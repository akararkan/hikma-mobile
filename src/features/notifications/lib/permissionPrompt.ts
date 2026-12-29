/* =========================================================
   When to ask for push permission (brief §4) — pure policy.

   · Never at first launch: only after a MOMENT (first message sent or
     received, first follow, first post).
   · A pre-permission AppSheet comes first ("Allow" / "Not now"); only Allow
     triggers the OS dialog.
   · "Not now" is remembered: ask again only after a meaningful new moment,
     at most once every 14 days, at most 3 times — then stop for good.
   · Already granted, or denied at OS level → never show the sheet (denied
     gets the calm settings banner instead, and not on every launch).
   · Android 13+: if the system will not show its dialog again, send the user to settings.
   ========================================================= */

export type Moment = 'first_message' | 'first_follow' | 'first_post'
export type OsPermission = 'granted' | 'undetermined' | 'denied'

export interface PromptState {
  /** Times the user chose "Not now". */
  declines: number
  /** Epoch ms of the last "Not now" (or null). */
  lastDeclinedAt: number | null
  /** Moments already used to ask (so one moment asks once). */
  usedMoments: Moment[]
  /** Epoch ms the settings banner was last dismissed. */
  bannerDismissedAt: number | null
}

export const EMPTY_PROMPT_STATE: PromptState = { declines: 0, lastDeclinedAt: null, usedMoments: [], bannerDismissedAt: null }

export const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000
export const MAX_DECLINES = 3

export type PromptDecision =
  | { action: 'none' }
  | { action: 'show_pre_permission'; moment: Moment }
  | { action: 'show_settings_banner' }

export function decidePrompt(
  os: OsPermission,
  moment: Moment | null,
  s: PromptState,
  now: number,
  /** Android 13+: the OS says it will not show its dialog again (blocked). */
  osWillNotAsk = false,
): PromptDecision {
  if (os === 'granted') return { action: 'none' }
  if (os === 'denied' || osWillNotAsk) {
    // Calm, not repeated: once every 14 days at most, and only when the user is somewhere settings-ish (no moment needed).
    const quiet = s.bannerDismissedAt !== null && now - s.bannerDismissedAt < COOLDOWN_MS
    return quiet ? { action: 'none' } : { action: 'show_settings_banner' }
  }
  if (!moment) return { action: 'none' }                          // never at first launch / with no value shown yet
  if (s.usedMoments.includes(moment)) return { action: 'none' }  // one ask per moment
  if (s.declines >= MAX_DECLINES) return { action: 'none' }       // stop for good
  if (s.lastDeclinedAt !== null && now - s.lastDeclinedAt < COOLDOWN_MS) return { action: 'none' }
  return { action: 'show_pre_permission', moment }
}

export const afterDecline = (s: PromptState, moment: Moment, now: number): PromptState =>
  ({ ...s, declines: s.declines + 1, lastDeclinedAt: now, usedMoments: [...new Set([...s.usedMoments, moment])] })

export const afterAllow = (s: PromptState, moment: Moment): PromptState =>
  ({ ...s, usedMoments: [...new Set([...s.usedMoments, moment])] })

export const afterBannerDismiss = (s: PromptState, now: number): PromptState => ({ ...s, bannerDismissedAt: now })

/** Parse persisted state defensively (storage is untrusted input). */
export function parsePromptState(raw: unknown): PromptState {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!o || typeof o !== 'object') return EMPTY_PROMPT_STATE
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    return {
      declines: Math.max(0, Math.min(99, Number((o as any).declines) || 0)),
      lastDeclinedAt: n((o as any).lastDeclinedAt),
      usedMoments: Array.isArray((o as any).usedMoments) ? (o as any).usedMoments.filter((m: unknown): m is Moment => m === 'first_message' || m === 'first_follow' || m === 'first_post') : [],
      bannerDismissedAt: n((o as any).bannerDismissedAt),
    }
  } catch { return EMPTY_PROMPT_STATE }
}
