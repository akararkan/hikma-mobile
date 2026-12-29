/* =========================================================
   "Seen" vs "read" (brief §6.5).

   seen = the row was shown on screen (clears the tab badge)
   read = the user opened it or marked it (clears the unread tint)

   A row counts as SEEN once it has been continuously visible for at least
   1 second. The tracker is a pure state machine driven by visibility
   events and a clock the caller injects, so it is testable without timers.
   ========================================================= */

export const SEEN_AFTER_MS = 1000

export class SeenTracker {
  private visibleSince = new Map<string, number>()
  private reported = new Set<string>()

  /** Rows currently on screen (call on every viewable-items change). Rows that left the screen lose their timer. */
  setVisible(ids: readonly string[], now: number): void {
    const next = new Set(ids)
    for (const id of [...this.visibleSince.keys()]) if (!next.has(id)) this.visibleSince.delete(id)
    for (const id of ids) if (!this.visibleSince.has(id) && !this.reported.has(id)) this.visibleSince.set(id, now)
  }

  /** Ids that have been visible for ≥ 1 s and not reported yet. Calling this marks them reported (idempotent). */
  due(now: number): string[] {
    const out: string[] = []
    for (const [id, since] of this.visibleSince) {
      if (now - since >= SEEN_AFTER_MS) { out.push(id); this.reported.add(id) }
    }
    for (const id of out) this.visibleSince.delete(id)
    return out
  }

  /** Milliseconds until the next row becomes due (for scheduling one timer), or null when nothing is pending. */
  nextDueIn(now: number): number | null {
    let best: number | null = null
    for (const since of this.visibleSince.values()) {
      const left = Math.max(0, SEEN_AFTER_MS - (now - since))
      best = best === null ? left : Math.min(best, left)
    }
    return best
  }

  reset(): void { this.visibleSince.clear(); this.reported.clear() }
}

/** Badge number for the tab: unseen rows, capped at "99+" (§6.5). */
export function badgeLabel(unseen: number): string | null {
  const n = Math.max(0, Math.trunc(unseen) || 0)
  if (n === 0) return null
  return n > 99 ? '99+' : String(n)
}
