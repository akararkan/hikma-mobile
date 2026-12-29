/* Shared test harness: a fake clock, fake timers, an in-memory key-value store, a fake policy server and a fake store lookup.
   Nothing here touches the network, the real clock or the device. */
import { createUpdateEngine } from '../engine.ts'
import { createPolicyClient } from '../policyClient.ts'
import { createPolicyStore } from '../policyStore.ts'
import { createStateStore, STATE_KEY } from '../stateStore.ts'

export const NOW = Date.UTC(2026, 11, 29, 12, 0, 0)
export const H = 3_600_000
export const D = 24 * H
export const ID = 'AAAAAAAAAAAAAAAAAAAAAA'

export const rawPolicy = (o = {}) => ({
  platform: 'android', latest: '2.0.0', recommended: '2.0.0', minSupported: '1.0.0', blocked: [], rolloutPercent: 100,
  notes: { en: ['Faster reels', 'Better chat on small screens'] }, ...o,
})

export function makeKv(map = new Map()) {
  return { map, get: k => (map.has(k) ? map.get(k) : null), set: (k, v) => { map.set(k, String(v)) }, remove: k => { map.delete(k) } }
}

export function harness(opts = {}) {
  let t = opts.now ?? NOW
  const kv = opts.kv ?? makeKv()
  const policies = createPolicyStore(kv)
  const stateStore = createStateStore(kv)
  const server = { policy: opts.policy === undefined ? rawPolicy() : opts.policy, mode: 'ok', calls: [] }
  /* The ETag follows the content, like a real server's. */
  const etagOf = () => { let x = 0; for (const c of JSON.stringify(server.policy)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `"p${x}"` }
  const transport = {
    async get(platform, { etag }) {
      server.calls.push({ platform, etag, at: t })
      if (server.mode === 'fail') throw new Error('offline')
      if (server.mode === '404' || server.policy === null) return { status: 404, etag: null, text: '' }
      if (server.mode === '500') return { status: 500, etag: null, text: '' }
      if (etag && etag === etagOf()) return { status: 304, etag, text: '' }
      return { status: 200, etag: etagOf(), text: JSON.stringify(server.policy) }
    },
  }
  const client = createPolicyClient({ transport, store: policies, now: () => t })
  const env = { busy: false, drafts: 0, store: 'confirmed', installed: opts.installed ?? '1.0.0', canOpenStore: opts.canOpenStore ?? true, storeCalls: 0 }
  const timers = []
  let tid = 0
  const engine = createUpdateEngine({
    platform: opts.platform ?? 'android',
    isDevBuild: !!opts.dev,
    now: () => t,
    launchedAt: opts.launchedAt ?? t - 10 * H,
    installedVersion: () => env.installed,
    osVersion: () => opts.os ?? '14',
    installId: () => (opts.installId === undefined ? ID : opts.installId),
    policies,
    fetchPolicy: (p, trig) => client.check(p, trig),
    stateStore,
    resolveStore: async () => { env.storeCalls++; return env.store },
    isBusy: () => env.busy,
    saveDrafts: () => { env.drafts++ },
    canOpenStore: () => env.canOpenStore,
    setTimer: (fn, ms) => { const id = ++tid; timers.push({ id, fn, at: t + ms }); return id },
    clearTimer: id => { const i = timers.findIndex(x => x.id === id); if (i >= 0) timers.splice(i, 1) },
  })
  return {
    engine, env, server, kv, policies, timers,
    now: () => t,
    /** Move the clock forward and run the timers that fell due. */
    advance(ms) {
      t += ms
      for (const x of [...timers].sort((a, b) => a.at - b.at)) if (x.at <= t) { timers.splice(timers.indexOf(x), 1); x.fn() }
    },
    state: () => JSON.parse(kv.map.get(STATE_KEY) ?? 'null'),
    /** A second engine over the same storage = the app was killed and started again. */
    restart(o = {}) { return harness({ ...opts, kv, now: t, policy: server.policy, ...o }) },
  }
}
