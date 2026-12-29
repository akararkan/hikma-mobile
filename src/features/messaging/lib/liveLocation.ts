/* =========================================================
   Location sharing rules — pure, unit-tested.

   What the SERVER enforces (and this mirrors only as a courtesy):
   durations exactly 15 min / 1 h / 8 h, updates ≥ 10 s apart,
   impossible jumps dropped, latest position only. What the CLIENT
   owns (spec §6.4): when to send — about every 20 m, or every 30 s
   while moving, every 2–5 minutes standing still, never faster
   than every 10 s. That decision is `shouldSendUpdate`.
   ========================================================= */

export const LIVE_DURATIONS = [
  { seconds: 900, label: '15 minutes' },
  { seconds: 3600, label: '1 hour' },
  { seconds: 28800, label: '8 hours' },
] as const
export const DEFAULT_LIVE_SECONDS = 3600

export const UPDATE_RULES = {
  minIntervalMs: 10_000,
  movedMeters: 20,
  movingIntervalMs: 30_000,
  stillIntervalMs: 180_000,
  /** Below this much movement since the last send the user is treated as standing still. */
  stillMeters: 5,
  poorAccuracyMeters: 100,
} as const

export interface Fix { latitude: number; longitude: number; accuracyMeters?: number | null; at: number }

const toRad = (d: number) => (d * Math.PI) / 180

/** Great-circle distance in metres. */
export function haversineMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6_371_000
  const dLat = toRad(b.latitude - a.latitude)
  const dLng = toRad(b.longitude - a.longitude)
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

export type SendReason = 'FIRST' | 'MOVED' | 'MOVING_TICK' | 'STILL_TICK' | 'TOO_SOON' | 'IDLE'

/** Should this fix be pushed to the server right now? `last` is the last fix that WAS sent. */
export function shouldSendUpdate(last: Fix | null, next: Fix, rules = UPDATE_RULES): { send: boolean; reason: SendReason } {
  if (!last) return { send: true, reason: 'FIRST' }
  const dt = next.at - last.at
  if (dt < rules.minIntervalMs) return { send: false, reason: 'TOO_SOON' }
  const moved = haversineMeters(last, next)
  if (moved >= rules.movedMeters) return { send: true, reason: 'MOVED' }
  if (moved >= rules.stillMeters) {
    return dt >= rules.movingIntervalMs ? { send: true, reason: 'MOVING_TICK' } : { send: false, reason: 'IDLE' }
  }
  return dt >= rules.stillIntervalMs ? { send: true, reason: 'STILL_TICK' } : { send: false, reason: 'IDLE' }
}

export const isPoorAccuracy = (m?: number | null, rules = UPDATE_RULES) => typeof m === 'number' && m > rules.poorAccuracyMeters

export function accuracyLabel(m?: number | null, approximate = false): string {
  if (approximate) return 'Approximate location'
  if (typeof m !== 'number' || !Number.isFinite(m)) return 'Accuracy unknown'
  const r = Math.max(1, Math.round(m))
  return isPoorAccuracy(m) ? `Poor accuracy (±${r} m)` : `Accurate to ±${r} m`
}

/** Round coordinates the way the server does for "approximate" (3 decimals ≈ 100 m), so the preview matches what is sent. */
export const roundApprox = (v: number) => Math.round(v * 1000) / 1000

export const formatCoords = (lat: number, lng: number, digits = 5) => `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`

/** A link that opens the platform's maps app — needs no SDK and no extra permission. */
export function mapsUrl(lat: number, lng: number, label: string | undefined, os: 'ios' | 'android' | 'web' | string): string {
  const q = encodeURIComponent(label || formatCoords(lat, lng, 6))
  if (os === 'ios') return `https://maps.apple.com/?ll=${lat},${lng}&q=${q}`
  if (os === 'android') return `geo:${lat},${lng}?q=${lat},${lng}(${q})`
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

/* ---------- viewer side ---------- */

export type Freshness = 'FRESH' | 'STALE' | 'UNAVAILABLE'

export const STALE_AFTER_MS = 120_000
export const UNAVAILABLE_AFTER_MS = 240_000

/** The server says FRESH/STALE/UNAVAILABLE at fetch time; between fetches the client ages the value itself. */
export function freshnessAt(updatedAtMs: number, nowMs: number): Freshness {
  const age = nowMs - updatedAtMs
  if (age >= UNAVAILABLE_AFTER_MS) return 'UNAVAILABLE'
  if (age >= STALE_AFTER_MS) return 'STALE'
  return 'FRESH'
}

export function agoLabel(updatedAtMs: number, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - updatedAtMs) / 1000))
  if (s < 60) return `Updated ${s} s ago`
  return `Updated ${Math.floor(s / 60)} min ago`
}

export function remainingLabel(endsAtMs: number, nowMs: number): string {
  const left = Math.max(0, endsAtMs - nowMs)
  if (left <= 0) return 'Ended'
  const mins = Math.ceil(left / 60_000)
  if (mins < 60) return `${mins} min left`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m ? `${h} h ${m} min left` : `${h} h left`
}

export type LiveState = 'ACTIVE' | 'EXPIRED' | 'STOPPED_BY_USER' | 'REVOKED' | 'PERMISSION_LOST' | 'SIGNED_OUT'

export function endedText(state: LiveState | string | null | undefined): string {
  switch (state) {
    case 'ACTIVE': return ''
    case 'PERMISSION_LOST': return 'Live location stopped — location access was turned off'
    default: return 'Live location ended'
  }
}

/** The one-line promise shown BEFORE sharing starts: who sees it, and when it ends. */
export function shareConfirmation(opts: { who: string; people?: number | null; endsAtMs: number; locale?: string }): string {
  const when = new Date(opts.endsAtMs).toLocaleTimeString(opts.locale, { hour: '2-digit', minute: '2-digit' })
  const audience = opts.people && opts.people > 1 ? `${opts.people} people in this group` : opts.who
  return `${audience} will see where you are until ${when}.`
}
