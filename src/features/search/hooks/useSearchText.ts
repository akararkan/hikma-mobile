/* Language-aware search strings: follows the app's content language. */
import React from 'react'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { compactCount, type CountLang } from '@/shared/lib/compactCount'
import { pluralize } from '@/shared/lib/plural'
import { countForms, searchLangFromApp, st, type SearchCountKey, type SearchLang, type SearchStringKey } from '../lib/strings'

export function useSearchText() {
  const t = useTheme()
  const lang: SearchLang = searchLangFromApp(t.prefs?.language ?? (t as any).language)
  return React.useMemo(() => ({
    lang,
    /** Translate a key; `{slots}` filled from params. */
    s: (key: SearchStringKey, params?: Record<string, string | number>) => st(lang, key, params),
    /** 12400 → "12.4K" / "12٫4 ألف". */
    count: (n: number | null | undefined) => compactCount(n, lang as CountLang),
    /** A counted string with the CLDR plural form for `n` (Arabic zero/one/two/few/many/other) and a compact
     *  number shown in `{count}`. A compact display ("12.4K") is not an integer any more, so it takes `other`. */
    sc: (key: SearchCountKey, n: number | null | undefined) => {
      const display = compactCount(n, lang as CountLang)
      const raw = Number(n) || 0
      const isCompact = display !== String(raw)
      return pluralize(lang, isCompact && Math.abs(raw) >= 1000 ? 0.5 : raw, countForms(lang, key), display)
    },
  }), [lang])
}
