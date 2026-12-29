/* =========================================================
   SeqCursor — where catch-up starts (docs/chat/BRIEF.md §15).

   The server numbers every visible message of a conversation
   1, 2, 3… (`seq`). Catch-up asks for "everything after N", so N
   must be the highest number with NOTHING missing below it — not
   the highest number seen. A live frame #10 that arrives while
   #8 and #9 were lost must not move the cursor past 7, or #8 and
   #9 are never fetched (the old id high-water had exactly that
   hole). Pure; no React.
   ========================================================= */

export class SeqCursor {
  private base = 0
  private readonly ahead = new Set<number>()

  /** Start over from a known-complete point (the newest page loaded: everything up to its top number is known). */
  reset(base = 0): void {
    this.base = Number.isSafeInteger(base) && base > 0 ? base : 0
    this.ahead.clear()
  }

  /** A catch-up page covered every number up to `n` (withheld numbers included). */
  coverTo(n: number): void {
    if (!Number.isSafeInteger(n) || n <= this.base) return
    this.base = n
    this.compact()
  }

  /** One message with this number arrived (live frame, page row). Returns true when it leaves a hole below it. */
  add(seq: number | null | undefined): boolean {
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq <= this.base) return this.ahead.size > 0
    this.ahead.add(seq)
    this.compact()
    return this.ahead.size > 0
  }

  /** Catch up from here: "after-seq?seq=value". */
  get value(): number { return this.base }

  /** True while some number above `value` is known but one below it is missing. */
  get hasGap(): boolean { return this.ahead.size > 0 }

  private compact(): void {
    while (this.ahead.has(this.base + 1)) { this.ahead.delete(this.base + 1); this.base++ }
    for (const s of this.ahead) if (s <= this.base) this.ahead.delete(s)
  }
}

/** The highest number among rows (0 when none carry one). */
export function maxSeq(rows: readonly ({ seq?: number | null } | null | undefined)[]): number {
  let m = 0
  for (const r of rows) { const s = r?.seq; if (typeof s === 'number' && Number.isSafeInteger(s) && s > m) m = s }
  return m
}
