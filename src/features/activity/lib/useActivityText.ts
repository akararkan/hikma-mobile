/* The page's text in the app's current language (English until translations are added; see lib/strings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { activityLang, at, atCount, type ActivityCountKey, type ActivityKey, type ActivityLang } from './strings'

export function useActivityText(): {
  lang: ActivityLang
  t: (key: ActivityKey, params?: Record<string, string | number>) => string
  tn: (key: ActivityCountKey, count: number, params?: Record<string, string | number>) => string
} {
  const { i18n } = useTranslation()
  const lang = activityLang(i18n.language)
  return React.useMemo(() => ({
    lang,
    t: (key, params) => at(lang, key, params),
    tn: (key, count, params) => atCount(lang, key, count, params),
  }), [lang])
}
