/* Storage drivers, bound to the ports. */
import { storage, secureStorage } from './storage.js'
import { createLocalCache } from './cache'
import type { KeyValueStore, LocalCache, SecureKeyStore } from './ports'

export type { KeyValueStore, LocalCache, SecureKeyStore } from './ports'
export { createLocalCache } from './cache'

/** MMKV (synchronous). */
export const keyValueStore: KeyValueStore = storage
/** Keychain / Keystore (synchronous). */
export const secureStore: SecureKeyStore = secureStorage
/** Typed, TTL'd JSON cache on MMKV. */
export const localCache: LocalCache = createLocalCache(keyValueStore, 'ika_cache')
