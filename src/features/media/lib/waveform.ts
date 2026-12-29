/* =========================================================
   Voice waveform strings → bar heights. Pure, so it is tested
   without a screen.

   Three shapes arrive:
   · Base64 of ~64 unsigned bytes (0–255 peaks): what the chat
     attachment pipeline stores after it measured the audio itself
     (backend WaveformMath + ChatMediaHooks). This is the normal
     case for a voice message today.
   · Base-36 characters, one per ~100 ms sample ('0'…'z' = 0…35):
     what the app's own recorder packs before upload.
   · A comma list of numbers.

   Base-36 packing only ever produces lowercase letters and digits,
   while Base64 of real audio practically always holds a capital,
   '+', '/' or '='. Reading Base64 as base-36 (the old behaviour)
   drew bars that had nothing to do with the voice.
   ========================================================= */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Bytes of a Base64 string, or null when it is not one. */
export function base64Bytes(s: string): number[] | null {
  const clean = s.replace(/\s+/g, '')
  if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null
  const out: number[] = []
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]!), b = B64.indexOf(clean[i + 1]!)
    const c = clean[i + 2] === '=' ? -1 : B64.indexOf(clean[i + 2]!)
    const d = clean[i + 3] === '=' ? -1 : B64.indexOf(clean[i + 3]!)
    const n = (a << 18) | (b << 12) | ((c < 0 ? 0 : c) << 6) | (d < 0 ? 0 : d)
    out.push((n >> 16) & 255)
    if (c >= 0) out.push((n >> 8) & 255)
    if (d >= 0) out.push(n & 255)
  }
  return out
}

const looksBase64 = (s: string) => /[A-Z+/=]/.test(s) && base64Bytes(s) !== null

/** The raw sample values of any of the three shapes, or [] when there is nothing usable. */
export function waveformSamples(raw: unknown): number[] {
  if (raw == null || raw === '') return []
  if (Array.isArray(raw)) return raw.map(Number).filter(Number.isFinite)
  const s = String(raw).trim()
  if (s.includes(',')) return s.split(',').map(Number).filter(Number.isFinite)
  if (looksBase64(s)) return base64Bytes(s)!
  return s.split('').map(ch => parseInt(ch, 36)).filter(Number.isFinite)
}

/** `count` bar heights in 0.15…1 (a floor so silence still draws a bar), scaled to the loudest sample. Null when
 *  fewer than 4 samples exist, so the caller can fall back to its placeholder shape. */
export function waveformBars(raw: unknown, count: number): number[] | null {
  const clean = waveformSamples(raw)
  if (clean.length < 4 || count < 1) return null
  const max = Math.max(...clean, 1)
  const step = clean.length / count
  return Array.from({ length: count }, (_, i) => {
    /* Each bar is the PEAK of its slice, so a short loud syllable never falls between two bars. */
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step))
    let peak = 0
    for (let k = from; k < Math.min(to, clean.length); k++) peak = Math.max(peak, clean[k]!)
    const v = peak / max
    return 0.15 + Math.max(0, Math.min(1, v)) * 0.85
  })
}
