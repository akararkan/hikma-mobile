/* =========================================================
   The anonymous request (guest mode, docs/guest/BRIEF.md section 6).

   Pure helpers for http.js, so the rules are tested under Node:
     - an anonymous call goes to the PUBLIC api (/api/v1/public/...);
     - it NEVER carries an Authorization header (not even one a caller
       passed by mistake), and carries no cookie;
     - the only thing that identifies the device is X-Guest-Id: 22
       base64url characters, or nothing at all.
   ========================================================= */
export const PUBLIC_PREFIX = '/api/v1/public'

/** Valid guest id: 22 base64url characters (packages/guest-core isValidGuestId). A bad one is simply not sent. */
export const GUEST_ID_RE = /^[A-Za-z0-9_-]{22}$/

/** A path for the public API: relative paths get the prefix; an /api/... path (already full) and an absolute URL are left alone. */
export function publicPath(path: string): string {
  return path.startsWith('/') && !path.startsWith('/api/') ? `${PUBLIC_PREFIX}${path}` : path
}

/** The headers of an anonymous call: whatever the caller passed, minus any credential, plus the guest id if it is valid. */
export function anonHeaders(base: Record<string, string>, guestId: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(base)) {
    const key = k.toLowerCase()
    if (key === 'authorization' || key === 'cookie' || key === 'x-guest-id') continue
    out[k] = v
  }
  if (typeof guestId === 'string' && GUEST_ID_RE.test(guestId)) out['X-Guest-Id'] = guestId
  return out
}
