/* Lets plain Node load the app's real transport files (shared/api/http.js and what it imports) for a test:
     · resolves the "@/…" alias to src/…, probing .ts / .tsx / .js like Metro does;
     · replaces the handful of NATIVE modules underneath with in-memory stand-ins.
   Nothing else is stubbed: config.js, errors.js, appEvents.js, uuid.js, the guard and the refresh core are
   the real files. Test support only — never imported by the app. */
import { registerHooks } from 'node:module'
import { Buffer } from 'node:buffer'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

const js = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`

const STUBS = {
  'react-native': js(`
    export const Platform = { OS: 'ios', select: (o) => (o.ios ?? o.default) }
    export const AppState = { addEventListener: () => ({ remove() {} }), currentState: 'active' }
  `),
  /* MMKV → a Map that the test can inspect through globalThis.__mmkv. */
  'react-native-mmkv': js(`
    const m = (globalThis.__mmkv ??= new Map())
    export const createMMKV = () => ({
      getString: (k) => m.get(k),
      set: (k, v) => { m.set(k, String(v)) },
      remove: (k) => { m.delete(k) },
      clearAll: () => { m.clear() },
      getAllKeys: () => [...m.keys()],
    })
  `),
  /* The keychain → a Map. Set globalThis.__keychainLocked = true to make every read throw, as iOS does
     while the device is locked. */
  '@/shared/device/secure-store': js(`
    const m = (globalThis.__keychain ??= new Map())
    const guard = () => { if (globalThis.__keychainLocked) throw new Error('keychain: interaction not allowed') }
    export const getItem = (k) => { guard(); return m.has(k) ? m.get(k) : null }
    export const setItem = (k, v) => { guard(); m.set(k, String(v)) }
    export const deleteItemAsync = async (k) => { m.delete(k) }
  `),
  '@/shared/device/device': js(`export const isDevice = true`),
  /* The running version (shared/lib/version.js reads it): the update headers are built from it. */
  '@/shared/device/constants': js(`export default { expoConfig: { version: '1.0.0', ios: { buildNumber: '1' } } }`),
  '@/shared/device/network': js(`export const addNetworkStateListener = () => ({ remove() {} })`),
  /* expo-image → counters, so a test can see that the image caches were emptied. */
  'expo-image': js(`
    const c = (globalThis.__imageCache ??= { memory: 0, disk: 0 })
    export const Image = {
      clearMemoryCache: async () => { c.memory += 1; return true },
      clearDiskCache: async () => { c.disk += 1; return true },
    }
  `),
  '@/shared/platform/files.js': js(`
    export const withFetchableFileParts = (x) => x
    export async function saveBlob() {}
  `),
}

const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.js']
function probe(base) {
  for (const ext of EXTENSIONS) {
    const file = base + ext
    if (existsSync(file) && statSync(file).isFile()) return file
  }
  return null
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true }
    /* The React bindings pull in the JSX runtime; the client itself (QueryClient, focusManager, onlineManager)
       lives in query-core, which is the very same class the app runs. */
    /* The update core package (the app gets this from tsconfig paths). */
    if (specifier === '@nibras/update-core') return nextResolve(pathToFileURL(path.resolve(SRC, '../packages/update-core/src/update.ts')).href, context)
    if (specifier === '@tanstack/react-query') return nextResolve('@tanstack/query-core', context)
    if (specifier.startsWith('@/')) {
      const file = probe(path.join(SRC, specifier.slice(2)))
      if (file) return nextResolve(pathToFileURL(file).href, context)
    } else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const file = probe(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier))
      if (file) return nextResolve(pathToFileURL(file).href, context)
    }
    return nextResolve(specifier, context)
  },
})
