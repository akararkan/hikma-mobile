/* The pure half of helpUrl: an explicit https address wins; otherwise `{origin}/help`. Anything that is not https is refused (null). */
const HTTPS = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[^\s]*)?$/

export function cleanHelpUrl(explicit: unknown, origin: unknown): string | null {
  const e = typeof explicit === 'string' ? explicit.trim() : ''
  if (e) return HTTPS.test(e) ? e : null
  const o = typeof origin === 'string' ? origin.trim().replace(/\/$/, '') : ''
  return HTTPS.test(o) && !/\/./.test(o.replace(/^https:\/\//, '')) ? `${o}/help` : null
}
