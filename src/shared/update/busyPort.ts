/* =========================================================
   The busy port (docs/update/BRIEF.md 4.8): "the person is in the
   middle of something, do not put an update prompt over it".

   Any screen or module says so with `pushBusy('upload')` and gets a
   function back that ends it. The update host reads `isBusy()` and
   waits; it never decides by looking at other features, so nothing
   here imports a feature. Reels and the feed are NOT busy (the app
   opens on Reels in guest mode), and are not in the list.

   Tokens, not counters: a screen that unmounts without releasing
   (a crash in cleanup) cannot leave the app busy for ever, because
   every token also expires (`ttlMs`, 30 minutes by default; a long
   upload renews it by calling pushBusy again).

   Pure: no React, no storage, no clock except the one passed in.
   ========================================================= */

/** Why the person is busy. The list is closed so a typo cannot hide a prompt. */
export type BusyReason =
  | 'auth'          // sign-in, sign-up, OTP, password reset, onboarding
  | 'guest_signup'  // the guest sign-up sheet is open
  | 'recording'     // recording audio or video
  | 'camera'        // the camera is open
  | 'upload'        // the upload queue is not empty
  | 'typing'        // a composer has unsent text, or the keyboard is open in one
  | 'checkout'      // checkout or payment (no shop yet: kept so the list matches the brief)
  | 'call'          // a call (calls were removed: kept for the same reason)
  | 'link'          // opened from a notification or a link, until the content is visible

export const BUSY_REASONS: readonly BusyReason[] = ['auth', 'guest_signup', 'recording', 'camera', 'upload', 'typing', 'checkout', 'call', 'link']

/** A token that nobody released is forgotten after this long. */
export const BUSY_TTL_MS = 30 * 60_000

export interface BusyRegistry {
  /** Start being busy. Returns the function that ends it (safe to call twice). */
  push(reason: BusyReason): () => void
  /** The reasons that are active right now (each once). */
  reasons(): readonly BusyReason[]
  isBusy(): boolean
  subscribe(fn: () => void): () => void
}

export function createBusyRegistry(now: () => number = Date.now, ttlMs: number = BUSY_TTL_MS): BusyRegistry {
  let next = 1
  const tokens = new Map<number, { reason: BusyReason; at: number }>()
  const listeners = new Set<() => void>()
  const tell = () => { for (const l of [...listeners]) { try { l() } catch { /* one bad listener must not stop the rest */ } } }
  const sweep = (): void => {
    const t = now()
    for (const [id, tok] of tokens) if (t - tok.at > ttlMs || tok.at > t + ttlMs) tokens.delete(id)
  }
  return {
    push(reason) {
      if (!BUSY_REASONS.includes(reason)) return () => {}
      const id = next++
      tokens.set(id, { reason, at: now() })
      tell()
      let done = false
      return () => { if (done) return; done = true; if (tokens.delete(id)) tell() }
    },
    reasons() {
      sweep()
      const seen = new Set<BusyReason>()
      for (const tok of tokens.values()) seen.add(tok.reason)
      return BUSY_REASONS.filter(r => seen.has(r))
    },
    isBusy() { sweep(); return tokens.size > 0 },
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
  }
}

/** The app's one registry. */
export const busy: BusyRegistry = createBusyRegistry()

export const pushBusy = (reason: BusyReason): (() => void) => busy.push(reason)
export const isBusy = (): boolean => busy.isBusy()
export const busyReasons = (): readonly BusyReason[] => busy.reasons()
export const subscribeBusy = (fn: () => void): (() => void) => busy.subscribe(fn)

/** A link or a notification opened the app: busy for a short while, until the content is on screen (BRIEF 4.8). */
export const LINK_BUSY_MS = 8000
export function noteLinkOpened(ms: number = LINK_BUSY_MS): void {
  const release = pushBusy('link')
  const timer = setTimeout(release, ms) as unknown as { unref?: () => void }
  timer.unref?.()   // Node (the tests): never keep the process alive for this
}
