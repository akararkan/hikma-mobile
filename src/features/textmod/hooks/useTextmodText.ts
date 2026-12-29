/* The text-moderation strings in the app's current language (English until translations are added; see ../strings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { mt, textmodLang, type TextmodKey, type TextmodLang } from '../strings'

export function useTextmodText(): { lang: TextmodLang; t: (key: TextmodKey, params?: Record<string, string | number>) => string } {
  const { i18n } = useTranslation()
  const lang = textmodLang(i18n.language)
  return React.useMemo(() => ({ lang, t: (key, params) => mt(lang, key, params) }), [lang])
}
