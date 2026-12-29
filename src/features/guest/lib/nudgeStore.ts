/* =========================================================
   The soft nudge's counters (docs/guest/BRIEF.md 4.5).

   They live ON THE DEVICE, in plain storage under the key
   `nibras.guest.nudge`, and they are NEVER sent anywhere: this file
   has no network code, and services/guestClient.ts sends only GET
   requests with no body (both are tested).

   The rules are packages/guest-core `onReelViewed` (first nudge after
   8 counted reels, then every 10, never within 3 minutes of the last,
   every 20 after 3 dismissals, counters reset each local day, no hard
   wall). A reel counts after it was visible 1,500 ms (`countsAsView`).
   ========================================================= */
import { NUDGE_START, onNudgeDismissed, onReelViewed, type NudgeShow, type NudgeState } from '@nibras/guest-core'
import type { KeyValue } from './keyValue'

const NUDGE_KEY = 'nibras.guest.nudge'

const int = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0)

/** A stored value is read back field by field; anything off starts fresh (a nudge is never a wall, so failing open is safe). */
export function readNudgeState(raw: string | null): NudgeState {
  if (!raw) return NUDGE_START
  let o: unknown
  try { o = JSON.parse(raw) } catch { return NUDGE_START }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return NUDGE_START
  const r = o as Record<string, unknown>
  return {
    day: typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day) ? r.day : '',
    viewedToday: int(r.viewedToday), sinceNudge: int(r.sinceNudge),
    lastNudgeAt: typeof r.lastNudgeAt === 'number' && Number.isSafeInteger(r.lastNudgeAt) && r.lastNudgeAt >= 0 ? r.lastNudgeAt : null,
    dismissals: int(r.dismissals),
  }
}

/** The local calendar day as YYYY-MM-DD. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function createNudgeStore(kv: KeyValue, clock: () => number) {
  const load = (): NudgeState => readNudgeState(kv.get(NUDGE_KEY))
  const save = (s: NudgeState): void => { try { kv.set(NUDGE_KEY, JSON.stringify(s)) } catch { /* counters are best effort */ } }
  return {
    state: load,
    /** One reel was visible for 1,500 ms or more. Returns whether to show the nudge. */
    countView(): NudgeShow {
      const now = clock()
      const r = onReelViewed(load(), localDay(now), now)
      save(r.state)
      return r.show
    },
    /** The person closed the nudge ("Not now", Back, tap outside). */
    dismissed(): void { save(onNudgeDismissed(load())) },
    clear(): void { kv.remove(NUDGE_KEY) },
  }
}
