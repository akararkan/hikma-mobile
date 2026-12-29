/* First http(s) URL in a message body, for the link-preview card — pure, unit-tested.
   Trailing punctuation that belongs to the sentence ( . , ; : ! ? ) ] ) is not part of the link. */

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/iu

export function firstHttpUrl(text: string | null | undefined): string | null {
  const m = URL_RE.exec(String(text || ''))
  if (!m) return null
  let u = m[0]
  /* Closing brackets only count when the URL itself opened one (Wikipedia-style "…_(film)"). */
  for (;;) {
    const last = u[u.length - 1]
    if (/[.,;:!?'"]/.test(last)) { u = u.slice(0, -1); continue }
    if (last === ')' && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length) { u = u.slice(0, -1); continue }
    if (last === ']' && (u.match(/\[/g) || []).length < (u.match(/\]/g) || []).length) { u = u.slice(0, -1); continue }
    break
  }
  try { return new URL(u).protocol.startsWith('http') ? u : null } catch { return null }
}

export const hostOf = (url: string): string => { try { return new URL(url).host.replace(/^www\./, '') } catch { return url } }
