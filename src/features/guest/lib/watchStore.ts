/* =========================================================
   What the guest watched, on the device only (docs/guest/BRIEF.md
   4.6 steps 5 and 6).

   Each event is the tags of a reel plus how long it was watched and
   how long it is. `topicsFromWatch` turns them into topics ON THE
   DEVICE; nothing is sent before the person taps "Use what I
   watched" after sign-up. The events are deleted after the
   interests step and after 14 days.
   ========================================================= */
import { SIGNALS, topicsFromWatch, type WatchEvent } from '@nibras/guest-core'
import type { KeyValue } from './keyValue'

const WATCH_KEY = 'nibras.guest.watch'
export const WATCH_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

interface Stored { readonly since: number; readonly events: readonly (WatchEvent & { readonly at: number })[] }

function read(raw: string | null, now: number): Stored {
  const empty: Stored = { since: now, events: [] }
  if (!raw) return empty
  let o: unknown
  try { o = JSON.parse(raw) } catch { return empty }
  if (typeof o !== 'object' || o === null) return empty
  const r = o as Record<string, unknown>
  const since = typeof r.since === 'number' && Number.isSafeInteger(r.since) ? r.since : now
  const events = (Array.isArray(r.events) ? r.events : []).flatMap((e): (WatchEvent & { at: number })[] => {
    if (typeof e !== 'object' || e === null) return []
    const x = e as Record<string, unknown>
    if (typeof x.watchedMs !== 'number' || typeof x.durationMs !== 'number' || typeof x.at !== 'number' || !Array.isArray(x.tags)) return []
    return [{ tags: x.tags.filter((t): t is string => typeof t === 'string').slice(0, SIGNALS.maxTagsPerEvent), watchedMs: x.watchedMs, durationMs: x.durationMs, at: x.at }]
  })
  return { since, events }
}

export function createWatchStore(kv: KeyValue, clock: () => number) {
  /** Old data is dropped on every read: 14 days after the first event, or events older than that. */
  const load = (): Stored => {
    const now = clock()
    const s = read(kv.get(WATCH_KEY), now)
    if (now - s.since > WATCH_MAX_AGE_MS) { kv.remove(WATCH_KEY); return { since: now, events: [] } }
    return { since: s.since, events: s.events.filter(e => now - e.at <= WATCH_MAX_AGE_MS) }
  }
  return {
    /** A reel was left: remember its tags and how much of it was watched. Reels without tags tell us nothing and are skipped. */
    record(tags: readonly string[], watchedMs: number, durationMs: number): void {
      if (!tags.length || !(durationMs > 0) || !Number.isFinite(watchedMs) || watchedMs <= 0) return
      const s = load()
      const events = [...s.events, { tags: tags.slice(0, SIGNALS.maxTagsPerEvent), watchedMs: Math.round(watchedMs), durationMs: Math.round(durationMs), at: clock() }].slice(-SIGNALS.maxEvents)
      try { kv.set(WATCH_KEY, JSON.stringify({ since: s.since, events })) } catch { /* best effort */ }
    },
    /** Up to 8 topic words, computed on the device. */
    topics(): string[] { return topicsFromWatch(load().events) },
    count(): number { return load().events.length },
    clear(): void { kv.remove(WATCH_KEY) },
  }
}

/** Which of the app's topic ids a watched tag stands for: the id itself, or one of its words ("movies" → movies_series). */
export function topicIdsForTags(tags: readonly string[], catalog: readonly string[], max = 8): string[] {
  const out: string[] = []
  for (const tag of tags) {
    const t = tag.normalize('NFC').toLowerCase().replace(/[\s-]+/g, '_')
    const hit = catalog.find(id => id === t) ?? (t.length >= 4 ? catalog.find(id => id.split('_').includes(t)) : undefined)
    if (hit && !out.includes(hit)) out.push(hit)
    if (out.length >= max) break
  }
  return out
}
