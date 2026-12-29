/* LocalCache over any KeyValueStore. Entries are JSON envelopes
   `{ v, exp? }` under a namespace prefix; an expired or unreadable
   entry reads as a miss and is removed, so callers never see stale
   or corrupt data. A key index is kept so `clear()` can drop exactly
   what this cache wrote without touching the session. */
import type { KeyValueStore, LocalCache } from './ports'

export function createLocalCache(store: KeyValueStore, namespace = 'cache'): LocalCache {
  const prefix = `${namespace}:`
  const indexKey = `${namespace}:__index`

  const readIndex = (): string[] => {
    try { return JSON.parse(store.getItem(indexKey) || '[]') } catch { return [] }
  }
  const writeIndex = (keys: string[]) => store.setItem(indexKey, JSON.stringify(keys))

  return {
    get<T>(key: string): T | null {
      const raw = store.getItem(prefix + key)
      if (raw == null) return null
      try {
        const env = JSON.parse(raw) as { v: T; exp?: number }
        if (env.exp != null && env.exp < Date.now()) { this.remove(key); return null }
        return env.v
      } catch {
        this.remove(key)
        return null
      }
    },
    set<T>(key: string, value: T, ttlMs?: number) {
      const env = JSON.stringify({ v: value, exp: ttlMs ? Date.now() + ttlMs : undefined })
      store.setItem(prefix + key, env)
      const idx = readIndex()
      if (!idx.includes(key)) writeIndex([...idx, key])
    },
    remove(key: string) {
      store.removeItem(prefix + key)
      writeIndex(readIndex().filter(k => k !== key))
    },
    clear() {
      for (const k of readIndex()) store.removeItem(prefix + k)
      writeIndex([])
    },
  }
}
