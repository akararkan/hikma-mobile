/* Lets `node --test` run the text-moderation feature's pure modules the way the app bundles them (npm run test:textmod):
     - "@nibras/textmod-core" resolves to its package source (the app gets this from tsconfig paths);
     - "@/x" resolves under src/ (the app's alias), with .ts / .tsx / index.ts probing;
     - a relative "./x.js" or extension-less "./x" import falls back to "./x.ts" (or "./x/index.ts").
   Test-only: nothing here is imported by the app. */
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TEXTMOD_CORE = pathToFileURL(resolve(root, 'packages/textmod-core/src/textmod.ts')).href

function aliased(specifier) {
  const base = resolve(root, 'src', specifier.slice(2))
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')]) {
    if (/\.(ts|tsx)$/.test(cand) && existsSync(cand)) return pathToFileURL(cand).href
  }
  /* A real .js file (the api's drivers and labels are plain JS): "@/x/y.js" stays as it is. */
  if (/\.js$/.test(specifier) && existsSync(resolve(root, 'src', specifier.slice(2)))) return pathToFileURL(resolve(root, 'src', specifier.slice(2))).href
  return null
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@nibras/textmod-core') return { url: TEXTMOD_CORE, shortCircuit: true }
    if (specifier.startsWith('@/')) {
      const url = aliased(specifier.endsWith('.js') ? specifier.slice(0, -3) : specifier) || aliased(specifier)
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
