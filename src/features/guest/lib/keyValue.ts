/** A small synchronous key-value store: the keychain or MMKV in the app, a Map in the tests. */
export interface KeyValue {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}
