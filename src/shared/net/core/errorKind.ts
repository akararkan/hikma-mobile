/* The fixed list of error kinds (brief §3.5), as a classification over the error shape this app already
   throws (shared/api/http.js ApiError: { name, status, code }). UI decides what to show from the KIND and the
   stable CODE — never from message text. */
export type ErrorKind =
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'rate_limited'
  | 'unsupported_version'
  | 'server'
  | 'circuit_open'
  | 'unknown'

export function kindFromStatus(status: number): ErrorKind {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404 || status === 410) return 'not_found'
  if (status === 408) return 'timeout'
  if (status === 409) return 'conflict'
  if (status === 400 || status === 422) return 'validation'
  if (status === 426) return 'unsupported_version'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'server'
  return 'unknown'
}

export interface ErrorLike {
  name?: string
  status?: number | null
  code?: string | null
}

/** Client-authored codes for failures that have no HTTP status. */
export const CLIENT_CODES = {
  timeout: 'CLIENT_TIMEOUT',
  network: 'NETWORK',
  refreshUnreachable: 'CLIENT_REFRESH_UNREACHABLE',
  circuitOpen: 'CLIENT_CIRCUIT_OPEN',
  unsafeUrl: 'CLIENT_UNSAFE_URL',
  notJson: 'CLIENT_NOT_JSON',
} as const

export function kindOf(e: ErrorLike | null | undefined): ErrorKind {
  if (!e) return 'unknown'
  if (e.name === 'AbortError') return 'aborted'
  const code = e.code ?? ''
  if (code === CLIENT_CODES.timeout) return 'timeout'
  if (code === CLIENT_CODES.circuitOpen) return 'circuit_open'
  if (code === CLIENT_CODES.network || code === CLIENT_CODES.refreshUnreachable || code === CLIENT_CODES.notJson) return 'network'
  const status = e.status
  /* No status at all: fetch itself failed (offline, DNS, TLS) — there is no envelope to read. */
  if (status === null || status === undefined) return 'network'
  /* Status 0 with a client code we did not recognise above (a refused URL, say). */
  if (status === 0) return 'unknown'
  return kindFromStatus(status)
}

/** True when sending the same request again may help (the retry layer still checks the method). */
export function isRetryableKind(kind: ErrorKind, status?: number | null): boolean {
  if (kind === 'network' || kind === 'timeout' || kind === 'rate_limited') return true
  return kind === 'server' && [502, 503, 504].includes(status ?? 0)
}

/** Short code for support screens: the end of a random request id. Safe to show; say it in an LTR isolate. */
export function supportCode(requestId: string | null | undefined): string | null {
  const id = typeof requestId === 'string' ? requestId.trim() : ''
  return id.length >= 8 ? id.slice(-8) : null
}

/* ---------- request ids (brief §3.4) ---------- */

/** RFC 9562 version-4 UUID from a secure random source that the caller supplies (so this file stays pure). */
export function uuidV4(randomBytes: (n: number) => Uint8Array): string {
  const b = randomBytes(16)
  if (!b || b.length < 16) throw new Error('uuidV4: the random source returned too few bytes')
  const x = Array.from(b.slice(0, 16))
  x[6] = (x[6] & 0x0f) | 0x40
  x[8] = (x[8] & 0x3f) | 0x80
  const h = x.map((n) => n.toString(16).padStart(2, '0'))
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`
}

/** What the server accepts as an incoming X-Request-Id; anything else it replaces with its own. */
export function isRequestId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(v)
}
