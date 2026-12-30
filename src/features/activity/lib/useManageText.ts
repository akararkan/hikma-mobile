/* The manage page's text in the app's current language (English until translations are added; see lib/manageStrings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { activityLang, mt, mtn, type ManageCountKey, type ManageKey } from './manageStrings'
import type { ActivityLang } from './strings'

export function useManageText(): {
  lang: ActivityLang
  t: (key: ManageKey, params?: Record<string, string | number>) => string
  tn: (key: ManageCountKey, count: number, params?: Record<string, string | number>) => string
} {
  const { i18n } = useTranslation()
  const lang = activityLang(i18n.language)
  return React.useMemo(() => ({
    lang,
    t: (key, params) => mt(lang, key, params),
    tn: (key, count, params) => mtn(lang, key, count, params),
  }), [lang])
}
