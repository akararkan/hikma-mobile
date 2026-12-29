/* =========================================================
   Startup / interaction marks (docs/perf, spec §2.6).

   Compare marks to each other, never to wall-clock time. Marks are kept in
   memory only (a handful of small objects). Output goes to the console in
   DEV builds ONLY — release bundles strip console.log and this file adds none.

   Marks, in the order a cold start should hit them:
     app_entry · root_mounted · auth_ready · feed_request_start ·
     feed_response · feed_first_item_visible · first_interaction_ready

   Read them from a debugger / a debug screen with `allMarks()`, or ask for
   the spans with `startupReport()`. A later Sentry/Perfetto hookup only has to
   call `onMark(listener)` — nothing else here needs to change.
   ========================================================= */
import { Platform } from 'react-native'

export type PerfMark = { name: string; t: number }

export const MARK_NAMES = [
  'app_entry',
  'root_mounted',
  'auth_ready',
  'feed_request_start',
  'feed_response',
  'feed_first_item_visible',
  'first_interaction_ready',
] as const
export type MarkName = typeof MARK_NAMES[number]

const marks: PerfMark[] = []
const listeners = new Set<(m: PerfMark) => void>()

/** Set ONLY for a measuring build (`scripts/perf/build-release-apk.sh` does): a release bundle has
 *  no console output, so one `[perf-report]` warn line carries the startup spans to `adb logcat`.
 *  Metro inlines EXPO_PUBLIC_* at bundle time — a normal release build never contains this line. */
const REPORT = process.env.EXPO_PUBLIC_PERF_REPORT === '1'

/** Works whether or not the TypeScript config includes the DOM typings. */
function now(): number {
  const perf = (globalThis as { performance?: { now(): number } }).performance
  return perf ? perf.now() : Date.now()
}

/** Record a named point in time. Only the FIRST hit of a name is kept, so a
 *  screen that re-mounts cannot move a startup mark. */
export function mark(name: MarkName | string): void {
  if (marks.some(m => m.name === name)) return
  const m = { name, t: now() }
  marks.push(m)
  if (__DEV__) {
    // DEV-only perf trace; stripped from release by transform-remove-console
    console.log(`[perf] ${name} +${(m.t - (marks[0]?.t ?? m.t)).toFixed(0)}ms`)
  }
  listeners.forEach(l => { try { l(m) } catch { /* a listener must never break startup */ } })
  if (REPORT && name === 'first_interaction_ready') {
    // warn survives transform-remove-console (error/warn are kept on purpose)
    console.warn(`[perf-report] ${JSON.stringify({ ...buildInfo(), ...startupReport() })}`)
  }
}

/** Milliseconds between two marks, or undefined if either is missing. */
export function measure(from: string, to: string): number | undefined {
  const a = marks.find(m => m.name === from)
  const b = marks.find(m => m.name === to)
  return a && b ? b.t - a.t : undefined
}

export function allMarks(): readonly PerfMark[] {
  return marks
}

/** Subscribe to marks as they land (e.g. to forward them as spans). */
export function onMark(listener: (m: PerfMark) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The spans a cold-start report needs, in ms from app_entry. */
export function startupReport(): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {}
  for (const n of MARK_NAMES) out[n] = measure('app_entry', n)
  return out
}

/** What kind of build is this? Tag every performance report with it. */
export function buildInfo(): { dev: boolean; hermes: boolean; platform: string; osVersion: string | number } {
  const g = globalThis as { HermesInternal?: unknown }
  return {
    dev: __DEV__,
    hermes: g.HermesInternal !== undefined,
    platform: Platform.OS,
    osVersion: Platform.Version,
  }
}
