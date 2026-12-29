/* Sign-out and account switch (brief §4.6, §5.6): what leaves the device, and when.

   Two rules, both fail-closed:

   1. WIPE BY DEFAULT. On sign-out every key in plain storage is removed EXCEPT a short written list of
      device-level settings (language choice, sound and motion switches…). A key nobody thought about is
      therefore private, not kept.

   2. PRIVATE DATA HAS AN OWNER. When a session ends on its own (expired, revoked) the person's drafts are
      kept, because the same person is about to sign in again — but they are kept under an owner marker.
      The next sign-in compares the marker with the account that just signed in: same account → nothing
      happens; any other account, or no marker at all → everything private is wiped BEFORE the first
      screen of the new session can render.

   Pure logic; the storage, cache and navigation calls are injected by shared/session. */

export interface KeepRules {
  /** Exact key names that survive a sign-out. */
  exact: readonly string[]
  /** Key prefixes that survive a sign-out. */
  prefixes: readonly string[]
}

/** Every stored key that is NOT on the keep-list, in a stable order. */
export function keysToWipe(allKeys: readonly string[], keep: KeepRules): string[] {
  const exact = new Set(keep.exact)
  return allKeys
    .filter((k) => !exact.has(k) && !keep.prefixes.some((p) => p !== '' && k.startsWith(p)))
    .slice()
    .sort()
}

export type OwnerDecision = 'keep' | 'wipe'

/**
 * @param marker  the owner recorded on this device (null when none was ever written)
 * @param userId  the account that just signed in
 * Only an exact, non-empty match keeps the data. A missing marker wipes: we can not prove whose data it is.
 */
export function ownerDecision(marker: string | null | undefined, userId: string | null | undefined): OwnerDecision {
  const m = typeof marker === 'string' ? marker.trim() : ''
  const u = typeof userId === 'string' ? userId.trim() : ''
  return m !== '' && u !== '' && m === u ? 'keep' : 'wipe'
}

export interface CleanupStep {
  name: string
  run(): unknown
}

/**
 * Runs the ordered clean-up. Every step runs even if an earlier one throws; a step that returns a promise is
 * not awaited (the next step must not wait on the network) but its rejection is swallowed.
 * @returns the names of the steps that threw, for a redacted log line.
 */
export function runCleanup(steps: readonly CleanupStep[]): string[] {
  const failed: string[] = []
  for (const step of steps) {
    try {
      const r = step.run()
      if (r && typeof (r as Promise<unknown>).then === 'function') (r as Promise<unknown>).then(undefined, () => {})
    } catch {
      failed.push(step.name)
    }
  }
  return failed
}

/* ---------- fresh install (brief §4.7) ----------
   iOS Keychain items can survive an uninstall; plain app storage does not. A marker in plain storage tells a
   fresh install apart, and a fresh install clears whatever the Keychain still holds before the first token
   read. An install that already has a live session and simply predates the marker is NOT fresh. */
export const INSTALL_MARKER = 'nibras.install.marker.v1'

export interface PlainKv {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

/** @returns true when leftover secrets were cleared. */
export function clearSecretsOnFreshInstall(plain: PlainKv, clearSecrets: () => void, newMarker: () => string, hasLiveSession: () => boolean): boolean {
  if (plain.getItem(INSTALL_MARKER) !== null) return false
  const upgrade = hasLiveSession()
  if (!upgrade) clearSecrets() // a leftover Keychain session from a previous install must not sign anyone in
  plain.setItem(INSTALL_MARKER, newMarker())
  return !upgrade
}
