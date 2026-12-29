/* =========================================================
   Voice waveform + playback speed — pure, unit-tested.

   Three encodings reach the client:
     · NEW pipeline: base64 of 64 bytes (0..255 linear peak)
     · the in-app recorder's own samples: base-36 characters
     · a comma list (older web clients)
   `decodeWaveform` returns bar heights 0..1, or null when there
   is nothing usable (the caller then falls back to a synthetic
   shape rather than drawing a flat line).
   ========================================================= */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Dependency-free base64 → bytes (Hermes' atob is not guaranteed on every RN version). */
export function base64Bytes(s: string): number[] | null {
  const clean = s.replace(/=+$/, '')
  if (!clean || /[^A-Za-z0-9+/]/.test(clean)) return null
  const out: number[] = []
  let buf = 0
  let bits = 0
  for (const ch of clean) {
    buf = (buf << 6) | B64.indexOf(ch)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 0xff)
      buf &= (1 << bits) - 1
    }
  }
  return out
}

/** Base64 for a 64-byte peak table always has uppercase letters, '+', '/' or '=' — base-36 recorder samples never do. */
const looksBase64 = (s: string) => s.length % 4 === 0 && /[A-Z+/=]/.test(s) && /^[A-Za-z0-9+/]+={0,2}$/.test(s)

export function decodeWaveform(raw: unknown, bars = 32): number[] | null {
  if (!raw) return null
  const s = String(raw).trim()
  let values: number[] | null = null
  if (s.includes(',')) {
    values = s.split(',').map(Number).filter(Number.isFinite)
  } else if (looksBase64(s)) {
    values = base64Bytes(s)
  } else if (/^[0-9a-z]+$/i.test(s)) {
    values = s.split('').map(c => parseInt(c, 36))
  }
  if (!values || values.length < 4) return null
  /* Normalised to the take's own loudest sample, so a quiet recording still draws a readable shape. */
  const scale = Math.max(...values, 1)
  const step = values.length / bars
  return Array.from({ length: bars }, (_, i) => {
    const lo = Math.floor(i * step)
    const hi = Math.max(lo + 1, Math.floor((i + 1) * step))
    let m = 0
    for (let j = lo; j < hi && j < values!.length; j++) m = Math.max(m, values![j])
    return Math.min(1, Math.max(0, m / scale))
  })
}

export const SPEEDS = [1, 1.5, 2] as const
export type Speed = (typeof SPEEDS)[number]

export const nextSpeed = (s: number): Speed => {
  const i = SPEEDS.findIndex(x => x === s)
  return SPEEDS[(i + 1) % SPEEDS.length]
}
export const speedLabel = (s: number) => (s === 1 ? '1×' : `${s}×`)

/** The next voice note to auto-play: the first UNPLAYED one after the one that just ended, from the same sender. */
export function nextUnplayed<T extends { id: string; senderId?: string | null; kind?: string }>(
  rows: T[], endedId: string, played: ReadonlySet<string>,
): T | null {
  const i = rows.findIndex(r => r.id === endedId)
  if (i < 0) return null
  const sender = rows[i].senderId
  for (let j = i + 1; j < rows.length; j++) {
    const r = rows[j]
    if (r.kind && r.kind !== 'VOICE') continue
    if (r.senderId !== sender) return null          // order is by sender: a different voice ends the run
    if (!played.has(r.id)) return r
  }
  return null
}
