/* =========================================================
   Storage ports — contracts for the three kinds of local
   persistence the app uses. Features and shared code depend on
   these shapes; the MMKV / Keychain implementations are
   registered below and are the only things that know the
   native libraries.

     KeyValueStore   synchronous string store (MMKV) — session
                     access token, preferences, flags.
     SecureKeyStore  synchronous, OS-keychain-backed (iOS
                     Keychain / Android Keystore) — the refresh
                     token and anything else long-lived.
     LocalCache      typed JSON cache with optional TTL — query
                     persistence, last-known-good payloads.
   ========================================================= */

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type SecureKeyStore = KeyValueStore

export interface LocalCache {
  get<T>(key: string): T | null
  set<T>(key: string, value: T, ttlMs?: number): void
  remove(key: string): void
  /** Drop every entry this cache wrote (sign-out). */
  clear(): void
}
