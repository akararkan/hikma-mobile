/* Lets `node --test` run the guest-mode feature's pure modules the way the app bundles them (npm run test:guest):
     - "@nibras/guest-core" resolves to packages/guest-core/src/guest.ts (the app gets this from tsconfig paths);
     - "@/x" resolves under src/ (the app's alias), with .ts / .tsx / index.ts probing;
     - "@/shared/api" (the whole app's api barrel) is a two-name stand-in: `adapters` (the REAL src/shared/api/adapters.js) and
       `assetUrl`; "@/shared/api/config.js" is a stand-in too (it needs the native env). The base is GUEST_API_BASE or
       http://localhost:8080, so the view-row code runs for real against recorded and live answers;
     - "@/x.js" resolves to the real .js file under src/;
     - a relative "./x.js" or extension-less "./x" import falls back to "./x.ts" (or "./x/index.ts").
   Test-only: nothing here is imported by the app. */
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CORE = pathToFileURL(resolve(root, 'packages/guest-core/src/guest.ts')).href

function aliased(specifier) {
  const base = resolve(root, 'src', specifier.slice(2))
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')]) {
    if (/\.(ts|tsx)$/.test(cand) && existsSync(cand)) return pathToFileURL(cand).href
  }
  return null
}

const dataUrl = code => `data:text/javascript,${encodeURIComponent(code)}`
const BASE = JSON.stringify((process.env.GUEST_API_BASE || 'http://localhost:8080').replace(/\/$/, ''))
const CONFIG_STUB = dataUrl(`export const API_BASE = ${BASE}
export function assetUrl(u) { if (!u || /^(https?:|data:|blob:|file:)/i.test(u)) return u; return API_BASE + (u.startsWith('/') ? u : '/' + u) }`)
const ADAPTERS_JS = pathToFileURL(resolve(root, 'src/shared/api/adapters.js')).href
const API_STUB = dataUrl(`import * as adapters from ${JSON.stringify(ADAPTERS_JS)}
export { adapters }
export { assetUrl } from ${JSON.stringify(CONFIG_STUB)}
`)

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@nibras/guest-core') return { url: CORE, shortCircuit: true }
    if (specifier === '@/shared/api/config.js') return { url: CONFIG_STUB, shortCircuit: true }
    if (specifier === '@/shared/api') return { url: API_STUB, shortCircuit: true }
    if (specifier.startsWith('@/') && specifier.endsWith('.js')) {
      const f = resolve(root, 'src', specifier.slice(2))
      if (existsSync(f)) return { url: pathToFileURL(f).href, shortCircuit: true }
    }
    if (specifier.startsWith('@/')) {
      const url = aliased(specifier.endsWith('.js') ? specifier.slice(0, -3) : specifier)
      if (url) return { url, shortCircuit: true }
    }
    try {
      return nextResolve(specifier, context)
    } catch (e) {
      if (/^\.\.?\//.test(specifier)) {
        for (const cand of [specifier.replace(/\.js$/, '.ts'), `${specifier}.ts`, `${specifier}/index.ts`]) {
          try { return nextResolve(cand, context) } catch { /* try the next spelling */ }
        }
      }
      throw e
    }
  },
})
