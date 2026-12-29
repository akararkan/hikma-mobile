/* Lets `node --test` run the update-prompt feature's pure modules the way the app bundles them (npm run test:update):
     - "@nibras/update-core" and "@nibras/guest-core" resolve to their package sources (the app gets this from tsconfig paths);
     - "@/x" resolves under src/ (the app's alias), with .ts / .tsx / index.ts probing;
     - a relative "./x.js" or extension-less "./x" import falls back to "./x.ts" (or "./x/index.ts").
   Test-only: nothing here is imported by the app. */
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const UPDATE_CORE = pathToFileURL(resolve(root, 'packages/update-core/src/update.ts')).href
const GUEST_CORE = pathToFileURL(resolve(root, 'packages/guest-core/src/guest.ts')).href

function aliased(specifier) {
  const base = resolve(root, 'src', specifier.slice(2))
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')]) {
    if (/\.(ts|tsx)$/.test(cand) && existsSync(cand)) return pathToFileURL(cand).href
  }
  return null
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@nibras/update-core') return { url: UPDATE_CORE, shortCircuit: true }
    if (specifier === '@nibras/guest-core') return { url: GUEST_CORE, shortCircuit: true }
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
