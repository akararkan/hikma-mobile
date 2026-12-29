/* =========================================================
   The address of the PUBLIC report form on the website
   (docs/guest/BRIEF.md decision D7): {origin}/help/report, with
   ?kind=&id= when the person came from a post, a reel, a comment
   or a profile. Pure.

   The phone never calls the report endpoint itself: it only opens
   this address in the system browser. A hostile id never reaches
   the address (same id and username rules as the guest core), and
   an origin that is not https gives no address at all.
   ========================================================= */

export const REPORT_FORM_PATH = '/help/report'
export const REPORT_KINDS = ['post', 'reel', 'profile', 'comment'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

const RE_ID = /^[A-Za-z0-9_-]{1,64}$/
const RE_USER = /^(?!.*\.\.)[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$/
const RE_ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/

export const isReportKind = (k: unknown): k is ReportKind => typeof k === 'string' && (REPORT_KINDS as readonly string[]).includes(k)

/** The target a report form can be prefilled with, or null (unknown kind such as a product, or a hostile id). */
export function reportPrefill(target: { readonly kind?: unknown; readonly id?: unknown } | null | undefined): { kind: ReportKind; id: string } | null {
  if (!target || !isReportKind(target.kind) || typeof target.id !== 'string') return null
  const ok = RE_ID.test(target.id) || (target.kind === 'profile' && RE_USER.test(target.id))
  return ok ? { kind: target.kind, id: target.id } : null
}

/** {origin}/help/report[?kind=..&id=..], or null when the origin is not an https address. A target that fails the rules is left out, not repaired. */
export function reportFormUrl(origin: unknown, target?: { readonly kind?: unknown; readonly id?: unknown } | null): string | null {
  if (typeof origin !== 'string') return null
  const base = origin.replace(/\/$/, '')
  if (!RE_ORIGIN.test(base)) return null
  const pre = reportPrefill(target)
  return pre ? `${base}${REPORT_FORM_PATH}?kind=${encodeURIComponent(pre.kind)}&id=${encodeURIComponent(pre.id)}` : `${base}${REPORT_FORM_PATH}`
}
