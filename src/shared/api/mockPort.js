/* =========================================================
   Mock transport port.

   http.js is infrastructure and must not import the fixture
   graph (src/mocks). Instead the composition root registers a
   resolver here — in development builds only — and `request()`
   asks the port. In a release build nothing registers, the
   port answers "miss", and the fixtures are never bundled
   (metro swaps src/composition/dev.ts for its no-op twin).
   ========================================================= */

let resolver = null

/** `fn(method, path, opts) → Promise<{hit:false} | {hit:true, value}>` */
export function setMockResolver(fn) { resolver = fn }

export async function resolveMockRequest(method, path, opts) {
  if (!resolver) return { hit: false }
  return resolver(method, path, opts)
}

/* The scripted notification replay used in mock mode (SSE never passes
   through request()). `fn(handlers) → Promise<() => void>` */
let streamer = null

export function setMockStream(fn) { streamer = fn }

/** Start the replay; returns a synchronous stop(). A no-op without a registered streamer. */
export function startMockStream(handlers) {
  let stop = () => {}
  let cancelled = false
  if (streamer) {
    Promise.resolve(streamer(handlers)).then(s => { if (cancelled) s?.(); else stop = s || stop }).catch(() => {})
  }
  return () => { cancelled = true; stop() }
}
