/* Per-host circuit breaker (brief §6.3): stop hammering a backend that is failing.
   It counts BACKEND failures only. Offline is not an open circuit, and neither is a 429. */
export type CircuitState = 'closed' | 'open' | 'half_open'

export interface CircuitOptions {
  /** Consecutive failures that open the circuit. */
  failureThreshold: number
  /** How long it stays open before one probe is allowed. */
  openMs: number
  now(): number
}

export class CircuitBreaker {
  private failures = 0
  private openedAt = 0
  private state: CircuitState = 'closed'
  private probing = false
  private readonly o: CircuitOptions

  constructor(o: CircuitOptions) {
    this.o = o
  }

  getState(): CircuitState {
    if (this.state === 'open' && this.o.now() - this.openedAt >= this.o.openMs) return 'half_open'
    return this.state
  }

  /** True if a request may go out. In half-open state exactly one probe is allowed at a time. */
  canRequest(): boolean {
    const s = this.getState()
    if (s === 'closed') return true
    if (s === 'open') return false
    if (this.probing) return false
    this.state = 'half_open'
    this.probing = true
    return true
  }

  /** Only server-side or network failures count. A 4xx from a healthy server is a success for this purpose. */
  onSuccess(): void {
    this.failures = 0
    this.probing = false
    this.state = 'closed'
  }

  onFailure(): void {
    this.probing = false
    if (this.state === 'half_open') {
      this.trip()
      return
    }
    this.failures += 1
    if (this.failures >= this.o.failureThreshold) this.trip()
  }

  /** How long until the next probe, for the "try again in N seconds" screen. */
  msUntilProbe(): number {
    if (this.getState() !== 'open') return 0
    return Math.max(0, this.openedAt + this.o.openMs - this.o.now())
  }

  private trip(): void {
    this.state = 'open'
    this.openedAt = this.o.now()
    this.failures = 0
  }
}

/** Failures that say the backend is unhealthy. A 429 is NOT one: it means slow down, not "the server is broken".
 *  While the DEVICE is offline nothing counts: a tunnel must not put the app into "server down". */
export function countsAsBackendFailure(kind: 'network' | 'timeout' | 'status', status?: number, deviceOnline = true): boolean {
  if (!deviceOnline) return false
  if (kind === 'network' || kind === 'timeout') return true
  return status !== undefined && [500, 502, 503, 504].includes(status)
}
