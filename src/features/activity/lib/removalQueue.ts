/* =========================================================
   Your activity: the honest undo (brief §10.2, "deferred commit").

   An undo that re-creates a like would notify the author again and
   move counts twice, so nothing is sent while undo is possible:

     1. remove()  the row leaves the screen at once (tombstone) and
                  waits in a pending batch, saved to device storage;
     2. undo()    inside the window cancels the whole batch, the rows
                  come back, and nothing was ever sent;
     3. after the window the deletes are sent (idempotent server-side);
     4. a batch left over from a closed app is sent on the next start
        (the user did choose to remove it);
     5. a failed delete brings its row back and says so; the list
        never pretends something is gone when it is not;
     6. several removals in a row share one batch ("3 removed · Undo"),
        and every removal restarts the timer.

   Pure: timers, clock, storage and the network are injected, so the
   rules are unit-tested (lib/__tests__/removalQueue.test.mjs).
   ========================================================= */

export interface PendingRemoval<T = unknown> {
  /** `${category}:${id}` */
  key: string
  category: string
  id: string
  /** The row, kept so it can be put back on undo or failure. */
  row?: T
}

export interface RemovalStore {
  load(): PendingRemoval[] | null
  save(items: PendingRemoval[]): void
}

/** What a bulk send tells back: how many the server did and skipped (never texts or id lists). */
export interface BatchOutcome { done?: number; skipped?: number }

export interface RemovalQueueDeps {
  send(category: string, id: string): Promise<void>
  /** Optional: send ALL pending rows of one category in one request (the manage page's bulk endpoints, so 100 removals
   *  are one call, not 100). Absent = one `send` per row, as before. A throw fails the whole group. */
  sendBatch?(category: string, items: PendingRemoval[]): Promise<BatchOutcome | void>
  store?: RemovalStore
  /** The undo window; a function so it can follow the screen reader (6 s, or 10 s while one is on). */
  windowMs?: number | (() => number)
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export type RemovalEvent<T = unknown> =
  | { type: 'pending'; items: PendingRemoval<T>[] }
  | { type: 'undone'; items: PendingRemoval<T>[] }
  | { type: 'committed'; items: PendingRemoval<T>[]; outcome?: BatchOutcome }
  | { type: 'failed'; items: PendingRemoval<T>[] }

export const removalKey = (category: string, id: string) => `${category}:${id}`

export function createRemovalQueue<T = unknown>(deps: RemovalQueueDeps) {
  const windowOf = () => (typeof deps.windowMs === 'function' ? deps.windowMs() : deps.windowMs ?? 6000)
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
  let batch: PendingRemoval<T>[] = []
  let timer: unknown = null
  /** Every key removed this session and not undone or failed: a late page can never bring it back. */
  const tombstones = new Set<string>()
  const inFlight = new Set<string>()
  const listeners = new Set<(e: RemovalEvent<T>) => void>()

  const emit = (e: RemovalEvent<T>) => { for (const l of [...listeners]) l(e) }
  /* The row itself is not stored: it can hold captions, and the queue only needs ids to finish the job. */
  const persist = () => deps.store?.save(batch.map(({ key, category, id }) => ({ key, category, id })))

  async function commit(items: PendingRemoval<T>[]) {
    const failed: PendingRemoval<T>[] = []
    const done: PendingRemoval<T>[] = []
    const sendGroup = deps.sendBatch
    if (sendGroup) {
      /* One request per category. The rows are marked in flight for the duration, exactly like single sends. */
      const groups = new Map<string, PendingRemoval<T>[]>()
      for (const p of items) {
        if (inFlight.has(p.key)) continue
        inFlight.add(p.key)
        groups.set(p.category, [...(groups.get(p.category) ?? []), p])
      }
      const outcomes: { rows: PendingRemoval<T>[]; outcome?: BatchOutcome }[] = []
      await Promise.all([...groups.entries()].map(async ([category, rows]) => {
        try {
          const outcome = (await sendGroup(category, rows.map(({ key, category: c, id }) => ({ key, category: c, id })))) || undefined
          done.push(...rows)
          outcomes.push({ rows, outcome })
        } catch { failed.push(...rows) } finally { for (const r of rows) inFlight.delete(r.key) }
      }))
      for (const f of failed) tombstones.delete(f.key)
      for (const o of outcomes) emit({ type: 'committed', items: o.rows, outcome: o.outcome })
      if (failed.length) emit({ type: 'failed', items: failed })
      return
    }
    await Promise.all(items.map(async (p) => {
      if (inFlight.has(p.key)) return
      inFlight.add(p.key)
      try { await deps.send(p.category, p.id); done.push(p) } catch { failed.push(p) } finally { inFlight.delete(p.key) }
    }))
    for (const f of failed) tombstones.delete(f.key)
    if (done.length) emit({ type: 'committed', items: done })
    if (failed.length) emit({ type: 'failed', items: failed })
  }

  function flushNow(): Promise<void> {
    if (timer != null) { clearTimer(timer); timer = null }
    const items = batch
    batch = []
    persist()
    return items.length ? commit(items) : Promise.resolve()
  }

  return {
    /** Hide the row now; send its delete when the window closes. A second remove of the same key is ignored. */
    remove(category: string, id: string, row?: T): number {
      const key = removalKey(category, id)
      if (tombstones.has(key) || inFlight.has(key)) return batch.length
      tombstones.add(key)
      batch = [...batch, { key, category, id, row }]
      persist()
      if (timer != null) clearTimer(timer)
      timer = setTimer(() => { timer = null; void flushNow() }, windowOf())
      emit({ type: 'pending', items: batch })
      return batch.length
    },
    /** Cancel the whole pending batch: nothing was sent, every row comes back. */
    undo(): PendingRemoval<T>[] {
      if (timer != null) { clearTimer(timer); timer = null }
      const items = batch
      batch = []
      persist()
      for (const p of items) tombstones.delete(p.key)
      if (items.length) emit({ type: 'undone', items })
      return items
    },
    /** Send the pending batch now (leaving the screen, app in background, sign-out). */
    flush: flushNow,
    /** Send what a closed app left behind (brief §10.2 step 5). */
    resume(): Promise<void> {
      const left = deps.store?.load() ?? []
      if (!left.length) return Promise.resolve()
      deps.store?.save([])
      for (const p of left) tombstones.add(p.key)
      return commit(left as PendingRemoval<T>[])
    },
    /** For callers that delete at once (a confirmed comment delete): still idempotent and still tombstoned. */
    async now(category: string, id: string, row?: T): Promise<boolean> {
      const key = removalKey(category, id)
      if (inFlight.has(key)) return false
      tombstones.add(key)
      let ok = false
      const items = [{ key, category, id, row }]
      inFlight.add(key)
      try { await deps.send(category, id); ok = true } catch { tombstones.delete(key) } finally { inFlight.delete(key) }
      emit({ type: ok ? 'committed' : 'failed', items })
      return ok
    },
    isRemoved: (category: string, id: string) => tombstones.has(removalKey(category, id)),
    tombstones: () => tombstones as ReadonlySet<string>,
    pending: () => batch,
    subscribe(fn: (e: RemovalEvent<T>) => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
  }
}

export type RemovalQueue<T = unknown> = ReturnType<typeof createRemovalQueue<T>>
