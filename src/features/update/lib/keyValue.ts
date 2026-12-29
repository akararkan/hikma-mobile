/** A small synchronous key-value store: MMKV in the app (lib/deviceStores.ts), a Map in the tests. Every call may throw; callers wrap. */
export interface KeyValue {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

/** Wraps a store so a throwing read or write never reaches the update code (storage can fail: full disk, locked device). */
export function safeKeyValue(kv: KeyValue): KeyValue {
  return {
    get: k => { try { return kv.get(k) } catch { return null } },
    set: (k, v) => { try { kv.set(k, v) } catch { /* the prompt just forgets this once */ } },
    remove: k => { try { kv.remove(k) } catch { /* nothing to remove */ } },
  }
}
