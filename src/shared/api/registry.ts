/* =========================================================
   Gateway registry — the dependency-inversion seam.

   Features (and shared code) depend on CONTRACTS: typed
   interfaces such as `AuthGateway`. They never import the HTTP
   implementation. Each feature declares its contract by
   augmenting this empty interface from its own `types/`:

       declare module '@/shared/api/registry' {
         interface Gateways { auth: AuthGateway }
       }

   and the composition root (src/composition) registers an
   implementation — the HTTP driver in a real build, an
   in-memory mock adapter for previews and tests. `api` (the
   barrel export) IS this registry, so call sites read
   `api.auth.login(...)` exactly as before, now typed by the
   contract rather than by whatever the JS happened to infer.

   Registration is additive and last-writer-wins so a test can
   swap a single gateway without rebuilding the rest.
   ========================================================= */

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Gateways {}

const registry = {} as Gateways

/** The live gateway table. Read it lazily (inside functions) — never at
 *  module scope — so a module can be imported before composition runs. */
export const gateways: Gateways = registry

export function registerGateways(impl: Partial<Gateways>): void {
  Object.assign(registry, impl)
}

/** Run `fn` with some gateways swapped, then restore. For tests/previews. */
export async function withGateways<T>(impl: Partial<Gateways>, fn: () => Promise<T> | T): Promise<T> {
  const keys = Object.keys(impl) as (keyof Gateways)[]
  const saved = Object.fromEntries(keys.map(k => [k, registry[k]])) as Partial<Gateways>
  Object.assign(registry, impl)
  try {
    return await fn()
  } finally {
    Object.assign(registry, saved)
  }
}
