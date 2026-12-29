/* =========================================================
   The update engine: the one place that turns "what the server
   said, what is installed, what the person did, what they are doing"
   into "show nothing / a sheet / the force screen / a Settings row".

   It DECIDES NOTHING ITSELF. decideUpdate (packages/update-core, copied
   as is from docs/update/code/update.ts) is the one decision; this file
   only feeds it and remembers the answers:

     · the cached policy and the check schedule (shouldCheckPolicy, in policyClient);
     · Later / Skip / cooldown (afterLater, afterSkip, afterSoftShown) in UpdateState;
     · the soft sheet is LATCHED once shown: closing the app instead of tapping
       Later starts the 12 hour cooldown (afterSoftShown on appear), and the
       cooldown must not make the open sheet vanish under the person;
     · busy: soft waits ("defer"); the first 60 s after launch count as busy
       except for force; force waits for the busy action, at most 5 minutes,
       saving drafts first, then shows anyway (docs/update/BRIEF.md 4.8);
     · development builds never prompt (E9);
     · an HTTP 426 (the server refused this build) runs the check at once and,
       if the policy copy somehow disagrees, still forces from the 426's own
       minimum (memory only).

   Pure over injected deps (clock, storage, network, store lookup): the
   tests run it with a fake clock and never touch the network.
   ========================================================= */
import {
  afterLater, afterSkip, afterSoftShown, compareVersions, decideUpdate, parseVersion,
  type CheckTrigger, type Decision, type Platform, type StoreState, type UpdateState, type VersionPolicy,
} from '@nibras/update-core'
import type { FetchOutcome } from './policyClient'

export const LAUNCH_GRACE_MS = 60_000
export const FORCE_WAIT_MS = 5 * 60_000
/** How long a decision waits for the store state before it goes on with `unknown`. */
export const STORE_WAIT_MS = 3500
/** At launch the cached decision is not held up for more than this. */
export const STORE_WAIT_LAUNCH_MS = 1500

export interface EngineDeps {
  readonly platform: Exclude<Platform, 'web'>
  /** Development builds never prompt (E9). */
  readonly isDevBuild: boolean
  readonly now: () => number
  readonly launchedAt: number
  readonly installedVersion: () => string
  readonly osVersion: () => string | null
  readonly installId: () => string | null
  readonly policies: { get(p: Platform): { readonly policy: VersionPolicy | null } }
  readonly fetchPolicy: (platform: Platform, trigger: CheckTrigger) => Promise<FetchOutcome>
  readonly stateStore: { load(): UpdateState; save(s: UpdateState): void }
  /** Is the target really in this person's store? May take a few seconds; the engine bounds the wait. */
  readonly resolveStore: (target: string) => Promise<StoreState>
  readonly isBusy: () => boolean
  /** Save composer and chat drafts (sync, through the existing draft stores) before a forced screen covers them. */
  readonly saveDrafts: () => void
  /** Is there any way to update (an Android Play module, or a store link built from our own ids)? */
  readonly canOpenStore: () => boolean
  readonly setTimer?: (fn: () => void, ms: number) => unknown
  readonly clearTimer?: (id: unknown) => void
}

export type UiMode = 'none' | 'soft' | 'force'
export interface UpdateUi {
  readonly mode: UiMode
  /** The decision behind `soft` or `force`. */
  readonly decision: Decision | null
  readonly policy: VersionPolicy | null
  readonly installed: string
  /** The quiet Settings row (level `nudge`), or null. */
  readonly nudge: Decision | null
  /** False: no Update button anywhere (no Apple id yet, no Play): show "Could not open the store." */
  readonly canOpenStore: boolean
}

export type ManualOutcome =
  | { readonly kind: 'failed' }
  | { readonly kind: 'latest' }
  | { readonly kind: 'found'; readonly decision: Decision; readonly policy: VersionPolicy }

const CLOSED: Omit<UpdateUi, 'installed' | 'canOpenStore'> = { mode: 'none', decision: null, policy: null, nudge: null }

const raceTimeout = <T,>(p: Promise<T>, ms: number, fallback: T, setTimer: NonNullable<EngineDeps['setTimer']>, clearTimer: NonNullable<EngineDeps['clearTimer']>): Promise<T> =>
  new Promise<T>(resolve => {
    const id = setTimer(() => resolve(fallback), ms)
    p.then(v => { clearTimer(id); resolve(v) }, () => { clearTimer(id); resolve(fallback) })
  })

export function createUpdateEngine(deps: EngineDeps) {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>))
  const listeners = new Set<() => void>()

  let state: UpdateState = deps.stateStore.load()
  let policy: VersionPolicy | null = deps.policies.get(deps.platform).policy
  let serverMin: string | null = null                       // from an HTTP 426, memory only
  const storeStates = new Map<string, StoreState>()
  let latched: { target: string; decision: Decision } | null = null
  let forceWaitSince: number | null = null
  let forceShown = false
  let wake: unknown = null
  let chain: Promise<unknown> = Promise.resolve()

  let ui: UpdateUi = { ...CLOSED, installed: deps.installedVersion(), canOpenStore: deps.canOpenStore() }

  const notify = (): void => { for (const l of [...listeners]) { try { l() } catch { /* a bad listener must not stop the rest */ } } }
  const same = (a: UpdateUi, b: UpdateUi): boolean =>
    a.mode === b.mode && a.policy === b.policy && a.installed === b.installed && a.canOpenStore === b.canOpenStore &&
    a.decision?.reason === b.decision?.reason && a.decision?.target === b.decision?.target && a.decision?.canUpdate === b.decision?.canUpdate && a.decision?.deadline === b.decision?.deadline &&
    a.nudge?.target === b.nudge?.target && a.nudge?.canSkip === b.nudge?.canSkip && a.nudge?.canUpdate === b.nudge?.canUpdate
  const publish = (next: UpdateUi): UpdateUi => { if (!same(ui, next)) { ui = next; notify() } return ui }

  const schedule = (atMs: number): void => {
    if (wake !== null) { clearTimer(wake); wake = null }
    const ms = Math.max(50, atMs - deps.now())
    wake = setTimer(() => { wake = null; evaluate() }, ms)
  }
  const cancelWake = (): void => { if (wake !== null) { clearTimer(wake); wake = null } }

  /** The policy the decision runs on: the cached one, raised by what an HTTP 426 said (memory only). */
  function effectivePolicy(): VersionPolicy | null {
    if (!serverMin) return policy
    const m = parseVersion(serverMin)
    if (!m) return policy
    if (!policy) return { platform: deps.platform, latest: serverMin, recommended: null, minSupported: serverMin, blocked: [], nextMin: null, minOs: null, rolloutPercent: 100, requireVersionHeader: false, notes: {} }
    const latest = parseVersion(policy.latest)!
    const min = parseVersion(policy.minSupported)!
    if (compareVersions(m, min) <= 0) return policy
    return { ...policy, minSupported: serverMin, latest: compareVersions(m, latest) > 0 ? serverMin : policy.latest }
  }

  function evaluate(): UpdateUi {
    const installed = deps.installedVersion()
    const canOpenStore = deps.canOpenStore()
    const base = { installed, canOpenStore }
    const p = effectivePolicy()
    if (!p || deps.isDevBuild) { latched = null; forceWaitSince = null; forceShown = false; cancelWake(); return publish({ ...CLOSED, ...base, policy: p }) }

    const now = deps.now()
    const store = storeStates.get(p.latest) ?? 'unknown'
    const inst = { platform: deps.platform, version: installed, osVersion: deps.osVersion(), installId: deps.installId() }
    const busyNow = deps.isBusy()
    const grace = now - deps.launchedAt < LAUNCH_GRACE_MS && now >= deps.launchedAt
    let d = decideUpdate(inst, p, state, { now, store, busy: busyNow || grace })
    if (d.level === 'force') d = decideUpdate(inst, p, state, { now, store, busy: busyNow })   // the first minute never holds back a force

    /* A latched soft sheet stays until the person closes it, the app is updated, a force arrives, or the target moves on. */
    if (latched) {
      const t = parseVersion(latched.target)
      const cur = parseVersion(installed)
      const done = !!t && !!cur && compareVersions(cur, t) >= 0
      if (done || d.level === 'force' || p.latest !== latched.target) latched = null
      else return publish({ ...CLOSED, ...base, policy: p, mode: 'soft', decision: latched.decision })
    }

    if (d.level !== 'force') { forceWaitSince = null; forceShown = false }

    if (d.level === 'force') {
      if (!forceShown && d.defer) {
        forceWaitSince ??= now
        const until = forceWaitSince + FORCE_WAIT_MS
        if (now < until) { schedule(until); return publish({ ...CLOSED, ...base, policy: p }) }
      }
      if (!forceShown) { forceShown = true; cancelWake(); try { deps.saveDrafts() } catch { /* drafts are best effort */ } }
      return publish({ ...CLOSED, ...base, policy: p, mode: 'force', decision: d })
    }

    if ((d.level === 'soft' || d.level === 'nudge') && !canOpenStore) return publish({ ...CLOSED, ...base, policy: p })

    if (d.level === 'soft') {
      if (d.defer) {
        if (!busyNow && grace) schedule(deps.launchedAt + LAUNCH_GRACE_MS)   // the busy registry wakes us for everything else
        return publish({ ...CLOSED, ...base, policy: p })
      }
      cancelWake()
      latched = { target: d.target!, decision: d }
      state = afterSoftShown(state, now)             // the 12 hour cooldown starts the moment the sheet appears
      deps.stateStore.save(state)
      return publish({ ...CLOSED, ...base, policy: p, mode: 'soft', decision: d })
    }

    return publish({ ...CLOSED, ...base, policy: p, nudge: d.level === 'nudge' ? d : null })
  }

  const resolveStore = async (target: string, waitMs: number): Promise<void> => {
    const s = await raceTimeout<StoreState>(deps.resolveStore(target), waitMs, 'unknown', setTimer, clearTimer)
    storeStates.set(target, s)
  }
  const wantsStore = (p: VersionPolicy | null): p is VersionPolicy => {
    if (!p) return false
    const cur = parseVersion(deps.installedVersion()), latest = parseVersion(p.latest)
    return !!cur && !!latest && compareVersions(cur, latest) < 0
  }

  function check(trigger: CheckTrigger): Promise<UpdateUi> {
    const run = async (): Promise<UpdateUi> => {
      if (deps.isDevBuild) return evaluate()
      const out = await deps.fetchPolicy(deps.platform, trigger)
      if (out.kind === 'updated') policy = out.policy
      else if (out.kind === 'not_modified' || out.kind === 'none' || out.kind === 'failed' || out.kind === 'skipped') policy = deps.policies.get(deps.platform).policy ?? policy
      const p = effectivePolicy()
      if (wantsStore(p)) await resolveStore(p.latest, STORE_WAIT_MS)
      return evaluate()
    }
    const next = chain.then(run, run)
    chain = next.catch(() => undefined)
    return next
  }

  return {
    /** Decide from the cached policy with no network; a pending update waits a moment for the store state so a force screen does not flicker. */
    async start(): Promise<UpdateUi> {
      if (wantsStore(policy) && !deps.isDevBuild) await resolveStore(policy.latest, STORE_WAIT_LAUNCH_MS)
      return evaluate()
    },
    check,
    evaluate,
    getUi: (): UpdateUi => ui,
    subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } },

    /** An API answer of HTTP 426: check at once. The server's own text is never used. */
    onUpgradeRequired(minVersion: string | null): Promise<UpdateUi> {
      if (!deps.isDevBuild && minVersion && parseVersion(minVersion)) {
        const cur = parseVersion(deps.installedVersion())
        if (cur && compareVersions(cur, parseVersion(minVersion)!) < 0) serverMin = minVersion
      }
      return check('api_upgrade_required')
    },

    /** The soft sheet: Later, swipe down, scrim tap, Android back. */
    later(): UpdateUi {
      const l = latched
      if (!l) return ui
      state = afterLater(state, l.target, deps.now(), l.decision.deadline)
      deps.stateStore.save(state)
      latched = null
      return evaluate()
    },
    /** The Settings card: Later. */
    laterFor(decision: Decision): UpdateUi {
      if (!decision.target) return ui
      state = afterLater(state, decision.target, deps.now(), decision.deadline)
      deps.stateStore.save(state)
      return evaluate()
    },
    /** The Settings card: Skip this version (the quiet nudge only, never soft or force). */
    skip(decision: Decision): UpdateUi {
      if (!decision.target || !decision.canSkip) return ui
      state = afterSkip(state, decision.target)
      deps.stateStore.save(state)
      return evaluate()
    },

    /** "Check for updates" (About) and "Check again" (force screen): no minimum gap, and what the person asked for is shown even if it was snoozed, skipped or outside the rollout. */
    async manualCheck(): Promise<ManualOutcome> {
      if (deps.isDevBuild) return { kind: 'latest' }
      const before = deps.policies.get(deps.platform).policy
      let failed = false
      const run = async (): Promise<void> => {
        const out = await deps.fetchPolicy(deps.platform, 'manual')
        failed = out.kind === 'failed'
        if (out.kind === 'updated') policy = out.policy
        else policy = deps.policies.get(deps.platform).policy ?? before ?? policy
      }
      const next = chain.then(run, run)
      chain = next.catch(() => undefined)
      await next
      if (failed) { evaluate(); return { kind: 'failed' } }
      const p = effectivePolicy()
      if (!p) { evaluate(); return { kind: 'latest' } }
      if (wantsStore(p)) await resolveStore(p.latest, STORE_WAIT_MS)
      evaluate()
      const store = storeStates.get(p.latest) ?? 'unknown'
      const d = decideUpdate(
        { platform: deps.platform, version: deps.installedVersion(), osVersion: deps.osVersion(), installId: deps.installId() },
        { ...p, rolloutPercent: 100 }, { snoozedVersion: null, snoozeUntil: 0, snoozeCount: 0, skippedVersion: null, lastSoftAt: null },
        { now: deps.now(), store, busy: false },
      )
      if (d.level === 'none') return { kind: 'latest' }
      return { kind: 'found', decision: d, policy: p }
    },

    /** The app came back to the foreground: ask (rate-limited) and decide again. */
    foreground: (): Promise<UpdateUi> => check('foreground'),
    launch: (): Promise<UpdateUi> => check('launch'),
    dispose(): void { cancelWake(); listeners.clear() },
  }
}
export type UpdateEngine = ReturnType<typeof createUpdateEngine>
