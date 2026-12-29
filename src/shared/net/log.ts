/* The one place the networking layer writes a diagnostic line (brief §3.10, §6.4).
   Every field passes the redactor first, so a URL, header or error object handed in here cannot carry a
   token out. In a development build the line goes to the console; in a store build it goes nowhere until
   a crash/telemetry sink is registered (owner decision 15), which then receives the ALREADY-redacted fields. */
import { redact } from './core/index.ts'

export type NetLogLevel = 'info' | 'warn' | 'error'
export type NetLogSink = (level: NetLogLevel, event: string, fields: unknown) => void

let sink: NetLogSink | null = null

/** Register where redacted lines go in a store build. Pass null to detach. */
export function setNetLogSink(fn: NetLogSink | null): void {
  sink = fn
}

const seen = new Set<string>()

/**
 * @param event  a fixed, code-authored name ("unsafe_url", "refresh_unreachable") — never built from data
 * @param fields small structured context; redacted here
 * @param onceKey when given, the line is written once per key for the life of the process (no log storms)
 */
export function netLog(level: NetLogLevel, event: string, fields?: Record<string, unknown>, onceKey?: string): void {
  if (onceKey !== undefined) {
    if (seen.has(onceKey)) return
    if (seen.size < 500) seen.add(onceKey)
  }
  const safe = redact(fields ?? {})
  try {
    if (sink) {
      sink(level, event, safe)
      return
    }
    if (typeof __DEV__ !== 'undefined' && __DEV__ && typeof console !== 'undefined') {
      const line = `[net] ${event} ${JSON.stringify(safe)}`
      if (level === 'error') console.error(line)
      else if (level === 'warn') console.warn(line)
      else console.log(line)
    }
  } catch { /* a diagnostic line must never break a request */ }
}
