/* Links and contacts on a profile page (owner, 2026-12-26: a profile is a name, a bio, and links and contacts).
   Turns the rows saved on the Links and contacts screen into what the page shows: an icon, a short label, and
   where a tap goes. Only public rows are shown. A contact the app can't open safely is copied instead.
   Pure module: no React, testable with node --test. */

export interface LinkIn { id?: string | number; platform?: string; url?: string; label?: string; isPublic?: boolean }
export interface ContactIn { id?: string | number; platform?: string; value?: string; label?: string; isPublic?: boolean }

export type Action = { kind: 'browser'; url: string } | { kind: 'open'; url: string } | { kind: 'copy'; text: string }

export interface ProfileLinkItem {
  key: string
  icon: 'globe' | 'link' | 'mail' | 'phone' | 'chat'
  label: string
  /** Read aloud: the label and the address or number. */
  a11y: string
  action: Action
}

/* Brand names are spelled the way the brands spell them. */
const BRAND: Record<string, string> = {
  YOUTUBE: 'YouTube', LINKEDIN: 'LinkedIn', GITHUB: 'GitHub', ORCID: 'ORCID', RESEARCHGATE: 'ResearchGate', WHATSAPP: 'WhatsApp',
}
const platformLabel = (p: string) =>
  BRAND[p] || p.toLowerCase().split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

/** An http(s) address, or null. A bare "example.org" gets https://; any other scheme is refused. */
export function webUrl(raw: string | undefined | null): string | null {
  const s = String(raw || '').trim()
  if (!s || /\s/.test(s)) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`
  return /^https?:\/\/[^/\s]+\.[^/\s]+/i.test(withScheme) ? withScheme : null
}

/** "https://www.example.org/" → "example.org" */
export function hostOf(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '')
}

const EMAIL = /^[^\s@<>()"']+@[^\s@<>()"']+\.[^\s@<>()"']+$/
const digitsOf = (s: string) => s.replace(/[\s().-]/g, '')

/** Where a public contact opens: mail, phone, WhatsApp and Telegram have safe addresses; the rest are copied. */
export function contactAction(platform: string, value: string): Action {
  const v = value.trim()
  switch (platform) {
    case 'EMAIL':
      return EMAIL.test(v) ? { kind: 'open', url: `mailto:${v}` } : { kind: 'copy', text: v }
    case 'PHONE': {
      const d = digitsOf(v)
      return /^\+?\d{5,16}$/.test(d) ? { kind: 'open', url: `tel:${d}` } : { kind: 'copy', text: v }
    }
    case 'WHATSAPP': {
      const d = digitsOf(v).replace(/^\+/, '')
      return /^\d{5,16}$/.test(d) ? { kind: 'browser', url: `https://wa.me/${d}` } : { kind: 'copy', text: v }
    }
    case 'TELEGRAM': {
      const h = v.replace(/^@/, '').replace(/^(https?:\/\/)?(t\.me|telegram\.me)\//i, '')
      return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(h) ? { kind: 'browser', url: `https://t.me/${h}` } : { kind: 'copy', text: v }
    }
    default:
      return { kind: 'copy', text: v }
  }
}

const CONTACT_ICON: Record<string, ProfileLinkItem['icon']> = { EMAIL: 'mail', PHONE: 'phone' }

export function profileLinkItems(links: LinkIn[] | null | undefined, contacts: ContactIn[] | null | undefined): ProfileLinkItem[] {
  const out: ProfileLinkItem[] = []
  for (const l of links || []) {
    if (l.isPublic === false) continue
    const url = webUrl(l.url)
    if (!url) continue
    const platform = l.platform || 'OTHER'
    const generic = platform === 'PERSONAL_WEBSITE' || platform === 'OTHER'
    const named = (l.label || '').trim()
    /* A website reads best as its address; a social profile as its network ("Instagram"). */
    /* The adapter fills an empty description with the platform's own name; that is not a name the user gave. */
    const own = named && named.toLowerCase() !== platformLabel(platform).toLowerCase() ? named : ''
    const label = own || (generic ? hostOf(url) : platformLabel(platform))
    out.push({ key: `l${l.id ?? out.length}`, icon: generic ? 'globe' : 'link', label, a11y: `${label}, ${hostOf(url)}`, action: { kind: 'browser', url } })
  }
  for (const c of contacts || []) {
    if (c.isPublic === false) continue
    const value = String(c.value || '').trim()
    if (!value) continue
    const platform = c.platform || 'OTHER'
    const label = platform === 'EMAIL' || platform === 'PHONE' ? value : platformLabel(platform)
    out.push({
      key: `c${c.id ?? out.length}`,
      icon: CONTACT_ICON[platform] || 'chat',
      label,
      a11y: `${platformLabel(platform)}, ${value}`,
      action: contactAction(platform, value),
    })
  }
  return out
}
