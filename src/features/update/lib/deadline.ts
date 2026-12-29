/* The announced deadline ("Required from 12 January") in the person's language. Digits stay Latin (the app's default numeral setting). Never throws. */
import type { UpdateLang } from './strings'

const LOCALE: Record<UpdateLang, string> = { en: 'en', ar: 'ar', ckb: 'ckb', kmr: 'ku-Latn' }

export function formatDeadline(ms: number, lang: UpdateLang): string {
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return ''
  for (const locale of [LOCALE[lang], 'en']) {
    try { return new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { day: 'numeric', month: 'long' }).format(d) } catch { /* try the next locale */ }
  }
  return d.toDateString()
}
