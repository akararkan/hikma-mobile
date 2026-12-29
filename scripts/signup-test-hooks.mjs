/* Lets `node --test` run the sign-up feature's pure modules the way the app bundles them (npm run test:signup):
     - "@nibras/signup-core" resolves to packages/signup-core/src/index.ts (the app gets this from tsconfig paths);
     - a relative "./x.js" import inside that package falls back to "./x.ts" (its source is TypeScript, written for tsc's NodeNext).
   Test-only: nothing here is imported by the app. */
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CORE = pathToFileURL(resolve(root, 'packages/signup-core/src/index.ts')).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@nibras/signup-core') return { url: CORE, shortCircuit: true }
    try {
      return nextResolve(specifier, context)
    } catch (e) {
      if (/^\.\.?\//.test(specifier) && specifier.endsWith('.js')) return nextResolve(specifier.slice(0, -3) + '.ts', context)
      throw e
    }
  },
})
