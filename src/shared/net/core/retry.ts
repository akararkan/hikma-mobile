/* Bounded retries with jitter (brief §3.7). No timers inside the logic, so it is testable. */
export interface BackoffPolicy {
  baseMs: number
  capMs: number
}

/** "Full jitter": a random wait between 0 and min(cap, base * 2^attempt). attempt starts at 0. */
export function backoffDelayMs(attempt: number, p: BackoffPolicy, rng: () => number = Math.random): number {
  const ceiling = Math.min(p.capMs, p.baseMs * 2 ** Math.max(0, attempt))
  return Math.floor(rng() * ceiling)
}

/** Retry-After is either whole seconds or an HTTP date. Returns milliseconds, or undefined if it cannot be read. */
export function parseRetryAfter(value: string | null | undefined, nowMs: number, maxMs = 5 * 60_000): number | undefined {
  if (value === null || value === undefined) return undefined
  const v = value.trim()
  if (v === '') return undefined
  if (/^\d+$/.test(v)) return Math.min(maxMs, Number(v) * 1000)
  const at = Date.parse(v)
  if (Number.isNaN(at)) return undefined
  return Math.min(maxMs, Math.max(0, at - nowMs))
}

export type FailureKind = 'network' | 'timeout' | 'aborted' | 'status'

export interface RetryContext {
  method: string
  kind: FailureKind
  status?: number
  hasIdempotencyKey: boolean
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE'])

/**
 * Which failures may be sent again.
 * - A user abort is never retried.
 * - Methods that are safe to repeat retry on network errors, timeouts, 408, 429, 502, 503 and 504.
 * - POST and PATCH retry only with an idempotency key, so a repeat cannot create a duplicate.
 * - Other 4xx and 500 are not retried: repeating them cannot help.
 */
export function isRetryable(c: RetryContext): boolean {
  if (c.kind === 'aborted') return false
  const repeatable = SAFE_METHODS.has(c.method.toUpperCase()) || c.hasIdempotencyKey
  if (!repeatable) return false
  if (c.kind === 'network' || c.kind === 'timeout') return true
  return c.status !== undefined && [408, 429, 502, 503, 504].includes(c.status)
}

export interface RetryPolicy extends BackoffPolicy {
  /** Total attempts including the first. */
  maxAttempts: number
  /** The whole operation, waits included, never takes longer than this. */
  budgetMs: number
}

export interface RetryDeps {
  sleep(ms: number): Promise<void>
  now(): number
  rng(): number
  signal?: AbortSignal
}

export interface RetryableError {
  retryable: boolean
  retryAfterMs?: number
}

/**
 * Runs `op` until it succeeds, the error is not retryable, attempts run out or the time budget is spent.
 * A server's Retry-After wins over our own backoff, but never beyond the budget.
 */
export async function runWithRetry<T>(op: (attempt: number) => Promise<T>, policy: RetryPolicy, deps: RetryDeps, toInfo: (e: unknown) => RetryableError): Promise<T> {
  const started = deps.now()
  for (let attempt = 0; ; attempt += 1) {
    if (deps.signal?.aborted) throw new Error('aborted')
    try {
      return await op(attempt)
    } catch (e) {
      const info = toInfo(e)
      const last = attempt + 1 >= policy.maxAttempts
      if (!info.retryable || last || deps.signal?.aborted) throw e
      const wait = info.retryAfterMs ?? backoffDelayMs(attempt, policy, deps.rng)
      if (deps.now() - started + wait > policy.budgetMs) throw e
      await deps.sleep(wait)
    }
  }
}
