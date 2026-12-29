/* =========================================================
   Engine gate — whether the v2 search engine is usable.

   The backend ships v2 behind `nibras.search.enabled`; an older
   or switched-off server answers 503 SEARCH_DISABLED (or has no
   such route at all: 404 / 405 / 501). Search must then fall back
   to the legacy engine WITHOUT telling the user anything broke —
   and without hammering the dead endpoint on every keystroke.

   Rules:
     · only "this server has no v2" answers close the gate;
     · being offline, a 5xx, a timeout or a 429 does NOT — legacy
       would fail the same way, and v2 may be back a second later;
     · a closed gate re-opens by itself after `cooldownMs`.
   Pure and clock-injected. `node --test`.
   ========================================================= */
export interface GateError { status?: number; code?: string }

export function meansNoEngine(err: GateError | null | undefined): boolean {
  if (!err) return false
  const status = Number(err.status)
  if (status === 404 || status === 405 || status === 501) return true
  return status === 503 && String(err.code || '').toUpperCase() === 'SEARCH_DISABLED'
}

export interface EngineGate {
  isOn(): boolean
  /** Report any v2 failure; closes the gate only when it means "no engine". Returns whether it closed. */
  report(err: GateError | null | undefined): boolean
  /** A v2 success re-opens a closed gate immediately. */
  ok(): void
  subscribe(fn: () => void): () => void
  /** Snapshot for useSyncExternalStore. */
  version(): number
}

export function createEngineGate(opts: { now?: () => number; cooldownMs?: number } = {}): EngineGate {
  const now = opts.now ?? Date.now
  const cooldownMs = opts.cooldownMs ?? 5 * 60_000
  let closedAt: number | null = null
  let v = 0
  const subs = new Set<() => void>()
  const bump = () => { v++; subs.forEach(f => f()) }
  const open = () => {
    if (closedAt == null) return true
    if (now() - closedAt >= cooldownMs) {
      closedAt = null
      /* Re-opening is discovered while a component is RENDERING (it asked
         `isOn()`), so subscribers are told on a microtask — notifying them
         synchronously would update other components mid-render. */
      v++
      queueMicrotask(() => subs.forEach(f => f()))
      return true
    }
    return false
  }
  return {
    isOn: open,
    report(err) {
      if (!meansNoEngine(err)) return false
      if (closedAt == null) { closedAt = now(); bump() }
      return true
    },
    ok() { if (closedAt != null) { closedAt = null; bump() } },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn) } },
    version: () => v,
  }
}
