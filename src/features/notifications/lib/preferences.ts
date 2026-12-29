/* =========================================================
   Notification preferences (brief §5; contract §3) — pure helpers around the
   `GET/PUT /api/v1/notification-settings` document.
   ========================================================= */
import { GROUPS, type SettingsGroup } from './catalogue.ts'

export type PreviewMode = 'ALWAYS' | 'WHEN_UNLOCKED' | 'NEVER'
export type BadgeMode = 'MESSAGES' | 'ALL' | 'OFF'
export type PauseDuration = '1H' | '8H' | 'TOMORROW' | 'INDEFINITE' | 'OFF'

export interface CategoryPref { category: string; types: string[]; push: boolean; inbox: boolean; locked: boolean }
export interface QuietHours { enabled: boolean; start: string; end: string; timeZone: string }
export interface PrefsDoc {
  categories: CategoryPref[]
  prefs: { previewMode: PreviewMode; appIconBadge: BadgeMode; quietHours: QuietHours; pausedUntil: string | null; emailEnabled: boolean }
}

/** §5.1 defaults, used by mock mode and as the fallback when an older server has no v2 settings. */
export function defaultPrefs(timeZone = 'UTC'): PrefsDoc {
  return {
    categories: GROUPS.map(g => ({ category: g.group.toUpperCase(), types: [...g.types], push: g.push, inbox: g.inbox, locked: g.locked })),
    prefs: { previewMode: 'WHEN_UNLOCKED', appIconBadge: 'MESSAGES', quietHours: { enabled: false, start: '22:00', end: '07:00', timeZone }, pausedUntil: null, emailEnabled: false },
  }
}

/** Flip one switch. A LOCKED category (Security) cannot be turned off — the server answers 422, the client never tries. */
export function withCategory(doc: PrefsDoc, category: string, patch: Partial<Pick<CategoryPref, 'push' | 'inbox'>>): PrefsDoc {
  return {
    ...doc,
    categories: doc.categories.map(c => {
      if (c.category !== category || c.locked) return c
      return { ...c, ...(patch.push !== undefined ? { push: patch.push } : {}), ...(patch.inbox !== undefined ? { inbox: patch.inbox } : {}) }
    }),
  }
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
export const isValidTime = (v: string): boolean => HHMM.test(v)

/** Quiet hours may span midnight (22:00 → 07:00). Start === end is invalid (it would silence nothing or everything). */
export function validQuietHours(q: Pick<QuietHours, 'start' | 'end'>): boolean {
  return isValidTime(q.start) && isValidTime(q.end) && q.start !== q.end
}

/** Is `now` (local HH:MM minutes) inside quiet hours? Handles the over-midnight span. */
export function inQuietHours(q: Pick<QuietHours, 'enabled' | 'start' | 'end'>, minutesOfDay: number): boolean {
  if (!q.enabled || !validQuietHours(q)) return false
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const a = m(q.start), b = m(q.end)
  return a < b ? minutesOfDay >= a && minutesOfDay < b : minutesOfDay >= a || minutesOfDay < b
}

/** "Until turned back on" is the far-future sentinel 9999-12-31 (contract §3.1). */
export type PauseState = { kind: 'off' } | { kind: 'until'; at: number } | { kind: 'indefinite' }
export function pauseState(pausedUntil: string | null | undefined, now: number): PauseState {
  if (!pausedUntil) return { kind: 'off' }
  const at = Date.parse(pausedUntil)
  if (!Number.isFinite(at) || at <= now) return { kind: 'off' }
  return pausedUntil.startsWith('9999') ? { kind: 'indefinite' } : { kind: 'until', at }
}

export const groupOfCategory = (category: string): SettingsGroup | null => GROUPS.find(g => g.group.toUpperCase() === category)?.group ?? null
