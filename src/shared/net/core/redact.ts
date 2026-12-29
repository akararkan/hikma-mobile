/* One scrubber for everything that may be written anywhere: a log line, an analytics property, a crash breadcrumb,
   a crash event (brief §3.10). Pure: no React, no React Native, no network.

   Three layers, in this order of trust:
     1. key NAMES     ("token", "password", "authorization", …) — the value is replaced whatever it is;
     2. value SHAPES  (a JWT, a Bearer header, user:password@host, a private-key block, a cloud key id);
     3. URL query and fragment pairs whose NAME is sensitive.
   It also bounds depth, string length and key counts, survives cycles and never passes binary data. */
export const REDACTED = '[REDACTED]'

/* Names that usually hold secrets. Matching is on the lower-cased name without separators. */
const SENSITIVE_SUBSTRINGS = ['authorization', 'token', 'secret', 'password', 'passwd', 'passcode', 'cookie', 'apikey', 'credential', 'session', 'jwt', 'signature', 'privatekey']
/* Short words are matched exactly, so "shipping" or "mapping" are not flagged by "pin". */
const SENSITIVE_EXACT = new Set(['otp', 'pin', 'code', 'sig', 'key', 'auth', 'sid', 'csrf', 'xsrf', 'pass', 'pwd'])

export function isSensitiveKey(key: string): boolean {
  const n = String(key).toLowerCase().replace(/[^a-z0-9]/g, '')
  return SENSITIVE_EXACT.has(n) || SENSITIVE_SUBSTRINGS.some((s) => n.includes(s))
}

const VALUE_PATTERNS: [RegExp, string][] = [
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, REDACTED], // JWT
  [/\bBearer\s+[\w.~+/=-]{8,}/gi, `Bearer ${REDACTED}`],
  [/\bBasic\s+[A-Za-z0-9+/=]{8,}/g, `Basic ${REDACTED}`],
  [/\bAKIA[0-9A-Z]{16}\b/g, REDACTED], // cloud access key id
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${REDACTED}@`], // user:password@host
]
const QUERY_PAIR = /([?&#;])([^=&#\s;]+)=([^&#\s;]*)/g

/** Scrubs secrets inside any string: tokens, auth headers, URL credentials and sensitive query or fragment values. */
export function scrubString(input: string): string {
  let s = String(input)
  for (const [re, rep] of VALUE_PATTERNS) s = s.replace(re, rep)
  return s.replace(QUERY_PAIR, (whole: string, sep: string, k: string) => (isSensitiveKey(k) ? `${sep}${k}=${REDACTED}` : whole))
}

export const scrubUrl = scrubString

export interface RedactOptions {
  maxDepth?: number
  maxString?: number
  maxKeys?: number
}

/** Deep, cycle-safe copy with secrets removed. Binary data and functions never pass through. */
export function redact(value: unknown, opts: RedactOptions = {}): unknown {
  const maxDepth = opts.maxDepth ?? 6
  const maxString = opts.maxString ?? 2000
  const maxKeys = opts.maxKeys ?? 100
  const seen = new WeakSet<object>()

  const walk = (v: unknown, depth: number): unknown => {
    if (v === null || v === undefined) return v
    if (typeof v === 'string') {
      const s = scrubString(v)
      return s.length > maxString ? `${s.slice(0, maxString)}...[truncated ${s.length - maxString}]` : s
    }
    if (typeof v === 'number' || typeof v === 'boolean') return v
    if (typeof v === 'bigint') return String(v)
    if (typeof v === 'function' || typeof v === 'symbol') return undefined
    if (depth >= maxDepth) return '[max depth]'
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? '[invalid date]' : v.toISOString()
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return '[binary]'
    if (typeof Blob !== 'undefined' && v instanceof Blob) return '[binary]'
    const obj = v as object
    if (seen.has(obj)) return '[circular]'
    seen.add(obj)
    if (v instanceof Error) {
      return { name: v.name, message: scrubString(v.message), stack: v.stack ? scrubString(v.stack) : undefined }
    }
    if (Array.isArray(v)) return v.slice(0, maxKeys).map((x) => walk(x, depth + 1))
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(obj).slice(0, maxKeys)) {
      out[key] = isSensitiveKey(key) ? REDACTED : walk((obj as Record<string, unknown>)[key], depth + 1)
    }
    return out
  }
  return walk(value, 0)
}

/* ---------- route templates: what a log line may say about WHERE a request went ----------
   A real path carries ids, share tokens and invite tokens ("/api/v1/links/8fK2…"). A log line gets the
   TEMPLATE instead: every segment that looks like an identifier becomes "{id}", and the query is dropped. */
const UUID_SEG = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DIGITS_SEG = /^\d+$/
/* An opaque token: 16+ url-safe characters, or 8+ that mix letters and digits (a word like "notifications" stays). */
const looksOpaque = (seg: string): boolean =>
  /^[A-Za-z0-9_-]{16,}$/.test(seg) || (/^[A-Za-z0-9_-]{8,}$/.test(seg) && /\d/.test(seg) && /[A-Za-z]/.test(seg))

export function routeTemplate(pathOrUrl: string): string {
  let p = String(pathOrUrl ?? '')
  const scheme = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(p)
  if (scheme) p = p.slice(scheme[0].length) || '/'
  p = p.split(/[?#]/)[0]
  return p.split('/').map((seg, i, all) => {
    if (seg === '') return seg
    let s = seg
    try { s = decodeURIComponent(seg) } catch { return '{id}' }
    if (UUID_SEG.test(s) || DIGITS_SEG.test(s) || looksOpaque(s)) return '{id}'
    if (s === 'undefined' || s === 'null') return s // the unhydrated-parameter bug must stay visible in logs
    /* Handles and other free text follow a collection segment we know carries personal names. */
    if (i > 0 && /^(u|users|tags|search)$/i.test(all[i - 1]) && !/^(me|search|suggest|recent|trending)$/i.test(s)) return '{id}'
    return /^[A-Za-z0-9._~-]{1,40}$/.test(s) ? s : '{id}'
  }).join('/')
}

/* ---------- analytics: only declared events and properties leave the device ---------- */
export type PropType = 'string' | 'number' | 'boolean'
export type EventSchema = Record<string, Record<string, PropType>>
export type SafeProps = Record<string, string | number | boolean>

const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/
const PHONE_LIKE = /(?:\+|00)\d[\d\s().-]{7,}\d/

/** Call once at startup and in tests. A schema may never declare a property that looks like a secret. */
export function assertSchemaSafe(schema: EventSchema): void {
  for (const [event, props] of Object.entries(schema)) {
    for (const p of Object.keys(props)) {
      if (isSensitiveKey(p)) throw new Error(`Analytics event "${event}" declares sensitive property "${p}"`)
    }
  }
}

export function sanitizeEvent(name: string, props: Record<string, unknown> | null | undefined, schema: EventSchema): { name: string; props: SafeProps } | null {
  const declared = Object.prototype.hasOwnProperty.call(schema, name) ? schema[name] : undefined
  if (!declared) return null // unknown events are dropped
  const out: SafeProps = {}
  for (const [k, type] of Object.entries(declared)) {
    const v = props?.[k]
    if (typeof v !== type) continue // wrong type or missing
    if (typeof v === 'string') {
      /* It looked like a secret, an email address or a phone number: drop the whole property, do not mask it. */
      if (looksPersonalOrSecret(v)) continue
      out[k] = v.slice(0, 100)
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) out[k] = v
    } else {
      out[k] = v as boolean
    }
  }
  return { name, props: out }
}

/** True when a string value must not leave the device in an analytics property: it carries something that looks
 *  like a secret, an email address or a phone number. */
export function looksPersonalOrSecret(v: string): boolean {
  return scrubString(v) !== v || EMAIL_LIKE.test(v) || PHONE_LIKE.test(v)
}

/**
 * Value-level guard for an analytics call that has no schema yet: keeps only small primitive properties and
 * DROPS any whose value looks like a secret, an email address or a phone number. Property names are not
 * judged here (sanitizeEvent + a schema do that); this is the floor, not the allow-list.
 */
export function scrubProps(props: Record<string, unknown> | null | undefined, maxString = 100): SafeProps {
  const out: SafeProps = {}
  if (!props) return out
  for (const [k, v] of Object.entries(props).slice(0, 20)) {
    if (typeof v === 'string') {
      if (!looksPersonalOrSecret(v)) out[k] = v.slice(0, maxString)
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) out[k] = v
    } else if (typeof v === 'boolean') {
      out[k] = v
    }
  }
  return out
}

/* ---------- crash reporting hooks (shapes match what Sentry-style SDKs pass to beforeBreadcrumb / beforeSend) ---------- */
export interface BreadcrumbLike {
  type?: string
  category?: string
  message?: string
  data?: Record<string, unknown>
}

const DROP_DATA_KEYS = new Set(['request_body', 'response_body', 'body', 'requestBody', 'responseBody'])

export function scrubBreadcrumb<T extends BreadcrumbLike>(b: T): T {
  const out: T = { ...b }
  if (typeof out.message === 'string') out.message = scrubString(out.message)
  if (out.data) {
    const data: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(out.data)) {
      if (DROP_DATA_KEYS.has(k)) continue
      data[k] = isSensitiveKey(k) ? REDACTED : redact(v)
    }
    out.data = data
  }
  return out
}

export interface EventLike {
  message?: string
  request?: { url?: string; headers?: Record<string, unknown>; cookies?: unknown; data?: unknown; query_string?: unknown }
  user?: { id?: string; email?: string; username?: string; ip_address?: string }
  extra?: Record<string, unknown>
  contexts?: Record<string, unknown>
  breadcrumbs?: BreadcrumbLike[]
  exception?: { values?: { type?: string; value?: string }[] }
}

export function scrubEvent<T extends EventLike>(e: T): T {
  const out: T = { ...e }
  if (typeof out.message === 'string') out.message = scrubString(out.message)
  if (out.request) {
    const { url, headers, query_string: qs } = out.request
    out.request = {
      url: typeof url === 'string' ? scrubUrl(url) : undefined,
      headers: headers ? (redact(headers) as Record<string, unknown>) : undefined,
      query_string: qs === undefined ? undefined : redact(qs),
      // cookies and bodies are never sent
    }
  }
  if (out.user) out.user = out.user.id ? { id: out.user.id } : undefined // opaque id only: no email, name or IP
  if (out.extra) out.extra = redact(out.extra) as Record<string, unknown>
  if (out.contexts) out.contexts = redact(out.contexts) as Record<string, unknown>
  if (out.breadcrumbs) out.breadcrumbs = out.breadcrumbs.map((b) => scrubBreadcrumb(b))
  if (out.exception?.values) {
    out.exception = { values: out.exception.values.map((v) => ({ ...v, value: typeof v.value === 'string' ? scrubString(v.value) : v.value })) }
  }
  return out
}
