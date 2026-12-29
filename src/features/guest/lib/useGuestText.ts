/* The guest screens' text in the app's current language (English until translations are added; see lib/strings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { gt, gtCount, guestLang, type GuestCountKey, type GuestKey, type GuestLang } from './strings'

export function useGuestText(): {
  lang: GuestLang
  t: (key: GuestKey, params?: Record<string, string | number>) => string
  tn: (key: GuestCountKey, count: number, params?: Record<string, string | number>) => string
} {
  const { i18n } = useTranslation()
  const lang = guestLang(i18n.language)
  return React.useMemo(() => ({
    lang,
    t: (key, params) => gt(lang, key, params),
    tn: (key, count, params) => gtCount(lang, key, count, params),
  }), [lang])
}
