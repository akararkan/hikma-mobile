/* Lazy accessors for gateways.

   The gateway table is filled by the composition root at app start. A module
   that captures `api.x` at import time (`const list = api.x.list`) would see
   an empty table if it were ever evaluated first. These wrappers defer the
   lookup to the first CALL, so import order stops mattering. */

export function lazyFn<F extends (...args: any[]) => any>(get: () => F): F {
  return ((...args: Parameters<F>) => get()(...args)) as F
}

export function lazyObj<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get: (_t, key) => {
      const target = get() as any
      const v = target[key]
      return typeof v === 'function' ? v.bind(target) : v
    },
  })
}
