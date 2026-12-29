/* =========================================================
   UUID helpers
   ---------------------------------------------------------
   The backend types most path ids and body ids as java.util.UUID. A string that is not one
   (a base36 "mxx2zph0-3hwb8lzm", a mock fixture id such as "u-amina") never reaches a
   controller: Spring answers 400 TYPE_MISMATCH for a path segment and 400 MALFORMED_JSON for
   a body field. So ids the client MAKES must be real UUIDs, and ids that may be legacy or
   foreign must pass isUuid() before they are sent.
   ========================================================= */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Is `v` a canonical RFC 4122 UUID string? */
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

/** A random (v4) UUID. Uses the platform CSPRNG when there is one, Math.random otherwise (ids only, not secrets). */
export function newUuid(rnd = defaultRandomBytes) {
  const b = rnd(16)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

function defaultRandomBytes(n) {
  const out = new Uint8Array(n)
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (c && typeof c.getRandomValues === 'function') return c.getRandomValues(out)
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256)
  return out
}

/** Ids of the mock fixtures (src/mocks/http/data.json): "u-amina", "p-12", "c-3" … Never a real server id. */
const MOCK_ID_SEGMENT = /^(?:u|p|c|q|r|n|a|rc|rcm|rsrc|rmed|lnk|src|ct|rct)-[a-z0-9]+$/i

/** Does this URL path contain a path segment that is a mock-fixture id? (Used by the dev guard in http.js.) */
export function pathHasMockId(path) {
  const clean = String(path || '').split('?')[0]
  if (!clean.startsWith('/api/')) return false
  return clean.split('/').some((seg) => MOCK_ID_SEGMENT.test(seg))
}

/** A persisted user that cannot belong to the real server: outside mock mode its id must be a UUID. */
export const isStaleMockUser = (u, mockOn) =>
  !!u && typeof u === 'object' && u.id != null && !mockOn && !isUuid(String(u.id))
