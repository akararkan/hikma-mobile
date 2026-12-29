/* =========================================================
   The upgrade port (docs/update/BRIEF.md 5.6): the API client
   (shared/api/http.js) saw HTTP 426 `upgrade_required`; the update
   host (features/update) listens and runs the `api_upgrade_required`
   check at once. The API client never imports UI, the same way it
   reaches the step-up host.

   The server's own words are never carried: only the minimum
   version, which the host does not even show.
   ========================================================= */

export type UpgradeHandler = (minVersion: string | null) => void

let handler: UpgradeHandler | null = null
let pending: { minVersion: string | null } | null = null

/** The host registers here. A 426 that arrived before the host mounted is delivered at once. */
export function setUpgradeHandler(fn: UpgradeHandler | null): void {
  handler = fn
  if (fn && pending) { const p = pending; pending = null; try { fn(p.minVersion) } catch { /* never break a request */ } }
}

/** http.js calls this when an answer is 426 with code `upgrade_required`. Never throws. */
export function reportUpgradeRequired(minVersion: unknown): void {
  const v = typeof minVersion === 'string' && /^[0-9.]{1,40}$/.test(minVersion) ? minVersion : null
  if (!handler) { pending = { minVersion: v }; return }
  try { handler(v) } catch { /* never break a request */ }
}
