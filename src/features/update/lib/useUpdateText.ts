/* The update screens' text in the app's current language (English until translations are added; see lib/strings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ut, updateLang, type UpdateKey, type UpdateLang } from './strings'

export function useUpdateText(): { lang: UpdateLang; t: (key: UpdateKey, params?: Record<string, string | number>) => string } {
  const { i18n } = useTranslation()
  const lang = updateLang(i18n.language)
  return React.useMemo(() => ({ lang, t: (key, params) => ut(lang, key, params) }), [lang])
}
