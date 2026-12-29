/* =========================================================
   A gate target for a TAG (docs/guest/BRIEF.md 4.3: follow is
   gated on tags too).

   The core only accepts ASCII ids (`[A-Za-z0-9_-]{1,64}`) as gate
   targets, and tags may be Arabic or Kurdish. The target is only a
   key for the gate and the stored intent; the tag itself travels in
   the return path (/tags/{tag}, checked by the core's own route
   table). So an ASCII tag is its own key, and any other tag gets a
   fixed-length key derived from its text (two FNV-1a hashes of the
   NFC form, `t` + 16 hex digits): stable, safe, never empty.
   ========================================================= */
const SAFE = /^[A-Za-z0-9_-]{1,64}$/

function fnv(text: string, seed: number): string {
  let h = seed >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** The gate target id for a tag, or null for an empty or oversized tag. */
export function tagTargetKey(tag: unknown): string | null {
  if (typeof tag !== 'string') return null
  const t = tag.normalize('NFC').replace(/^#/, '').trim()
  if (t.length === 0 || t.length > 50) return null
  return SAFE.test(t) ? t : `t${fnv(t, 0x811c9dc5)}${fnv(t, 0x9e3779b1)}`
}
