/* =========================================================
   Development-only wiring: the mock transport and mock
   gateway adapters.

   This file is the ONLY importer of src/mocks. metro.config.js
   redirects it to ./dev.prod.ts in release builds (and
   `expo export`), so no fixture or mock adapter ever reaches
   a shipped bundle. Both modes still work in every dev build:

     · HTTP-level fixtures   EXPO_PUBLIC_USE_MOCK=true  (or the
       `ika_mock` storage key) — the real gateways run against a
       fake wire, so adapters and error envelopes are exercised.
     · Gateway-level mocks   EXPO_PUBLIC_GATEWAYS=mock — the
       contracts are served by the in-memory adapters, with no
       transport at all (storybook-style previews, unit tests).
   ========================================================= */
import { setMockResolver, setMockStream } from '@/shared/api/mockPort.js'
import { registerGateways } from '@/shared/api/registry'

export function installDevDrivers(): void {
  setMockResolver(async (method: string, path: string, opts: any) => {
    const mock = await import('@/mocks/http/index.js')
    return mock.resolveMock(method, path, opts)
  })

  setMockStream(async (handlers: any) => {
    const mock = await import('@/mocks/http/index.js')
    return mock.mockStream(handlers)
  })

  if (process.env.EXPO_PUBLIC_GATEWAYS === 'mock') {
    void import('./mockGateways').then(m => registerGateways(m.createMockGateways()))
  }
}
