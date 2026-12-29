/* =========================================================
   Group chat text + rules — pure, unit-tested.

   · system-message rendering from the server's {k, p} params and
     the per-language catalog (GET /chat/i18n/groups?lang=), with
     plural categories and bidi-isolated names
   · the 403/429 denial codes a send can come back with
   · @mention token detection for the picker
   · mute choices and labels
   ========================================================= */
/* Self-contained on purpose: the helpers are tested with plain `node --test`, which cannot resolve extensionless imports. */
const isolate = (s: string) => `\u2068${s}\u2069`

export interface SystemParams { k: string; p: Record<string, string | number | null | undefined> }

export function parseSystemParams(raw: unknown): SystemParams | null {
  if (!raw) return null
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw
    return v && typeof (v as any).k === 'string' ? { k: (v as any).k, p: (v as any).p || {} } : null
  } catch { return null }
}

/** Plural category for the catalog's `key.category` variants (Arabic has six, Sorani and Kurmanji two). */
export function pluralCategory(n: number, lang: string): string {
  /* Hermes may ship no (or a partial) Intl.PluralRules, so the CLDR rules for our four languages are written out
     (same table as shared/lib/plural.ts; duplicated because this file must stay import-free for `node --test`). */
  const v = Math.abs(Number(n))
  if (!Number.isFinite(v) || !Number.isInteger(v)) return 'other'
  if (String(lang).toLowerCase().startsWith('ar')) {
    if (v === 0) return 'zero'
    if (v === 1) return 'one'
    if (v === 2) return 'two'
    const m = v % 100
    return m >= 3 && m <= 10 ? 'few' : m >= 11 && m <= 99 ? 'many' : 'other'
  }
  return v === 1 ? 'one' : 'other'
}

const NAME_KEYS = new Set(['actor', 'target', 'title', 'name'])

/**
 * Fill `{placeholders}` from params. Names/titles are wrapped in U+2068…U+2069 so an Arabic name inside an
 * English sentence (or the reverse) cannot reorder the words around it. Numbers are left plain.
 */
export function fillTemplate(template: string, params: Record<string, any>, resolveName?: (id: string) => string | null): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    let v = params[key]
    if (v == null) return ''
    if ((key === 'actor' || key === 'target') && resolveName) v = resolveName(String(v)) || String(v)
    return NAME_KEYS.has(key) ? isolate(String(v)) : String(v)
  })
}

/**
 * The sentence for a SYSTEM message. Returns null when the catalog has nothing for the key, so the caller can
 * fall back to the server's English `body`.
 */
export function renderSystem(
  sp: SystemParams | null,
  strings: Record<string, string> | null | undefined,
  lang: string,
  resolveName?: (id: string) => string | null,
): string | null {
  if (!sp || !strings) return null
  const n = Number(sp.p?.n)
  const plural = Number.isFinite(n) ? strings[`${sp.k}.${pluralCategory(n, lang)}`] : undefined
  const template = plural ?? strings[sp.k]
  return template ? fillTemplate(template, sp.p || {}, resolveName) : null
}

/* ---------- send denials ---------- */

export const SEND_DENIAL: Record<string, string> = {
  ANNOUNCEMENT_MODE: 'Only admins can send messages in this group.',
  MEDIA_ADMINS_ONLY: 'Only admins can send photos, videos, voice messages or files here.',
  LINKS_ADMINS_ONLY: 'Only admins can send links here.',
  POLLS_ADMINS_ONLY: 'Only admins can create polls here.',
  NEWCOMER_LIMIT: 'New members can’t send links or media yet. Try again in a little while.',
  EVERYONE_ADMINS_ONLY: 'Only admins can mention everyone.',
  EVERYONE_RATE_LIMITED: 'You can mention everyone only a few times per hour.',
  READ_ONLY: 'You’re restricted from posting in this group.',
  EDIT_WINDOW_EXPIRED: 'Messages can only be edited for 15 minutes after sending.',
  DELETE_WINDOW_EXPIRED: 'It’s too late to delete this for everyone.',
  PIN_LIMIT: 'You can pin up to 3 messages. Unpin one first.',
  GROUP_FULL: 'This group is full.',
  INVITE_INVALID: 'This invite link is invalid or has expired.',
  INVITATION_INVALID: 'This invitation is no longer valid.',
  ANONYMOUS_POLL: 'This poll is anonymous.',
  SLOW_MODE: 'Slow mode is on. Wait a moment before sending again.',
}
export const sendDenial = (code?: string | null) => (code ? SEND_DENIAL[code] ?? null : null)

/* ---------- mentions ---------- */

/** The @token being typed at `caret`, or null. `@` must start the text or follow whitespace (so e-mails don't open the picker). */
export function mentionAt(text: string, caret: number): { query: string; start: number } | null {
  const upto = text.slice(0, caret)
  const m = /(^|\s)@([^\s@]{0,32})$/u.exec(upto)
  return m ? { query: m[2], start: upto.length - m[2].length - 1 } : null
}

export const applyMention = (text: string, at: { start: number }, caret: number, handle: string) =>
  `${text.slice(0, at.start)}@${handle} ${text.slice(caret)}`

/** Is `@everyone` / `@all` in the text? Used to show the admins-only hint before the server says no. */
export const mentionsEveryone = (text: string) => /(^|\s)@(everyone|all)(?=\s|$)/iu.test(text)

/* ---------- mute ---------- */

export const MUTE_CHOICES = [
  { value: '8h', label: 'For 8 hours' },
  { value: '1w', label: 'For 1 week' },
  { value: 'always', label: 'Always' },
] as const

export function muteSummary(mute: string | null | undefined, mentionsOnly: boolean): string {
  const base = mute === '8h' ? 'Muted for 8 hours' : mute === '1w' ? 'Muted for 1 week' : mute === 'always' ? 'Muted' : 'Not muted'
  return mentionsOnly ? (mute && mute !== 'off' ? `${base} · mentions only` : 'Mentions only') : base
}

/* ---------- group size ---------- */

export function memberCountLabel(n: number, max?: number | null): string {
  return max ? `${n} of ${max} members` : `${n} member${n === 1 ? '' : 's'}`
}

/** Seen-by is a list only for small groups; above that it is a count. */
export const seenAsList = (audience: number, listAvailable?: boolean) => listAvailable ?? audience <= 50
