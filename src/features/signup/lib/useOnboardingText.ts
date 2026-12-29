/* Steps 7 to 11 text in the app's current language (English until translations are added; see lib/onboardingStrings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { onbLang, ot, otCount, topicLabel, type OnbCountKey, type OnbKey, type OnbLang } from './onboardingStrings'

export function useOnboardingText(): {
  lang: OnbLang
  t: (key: OnbKey, params?: Record<string, string | number>) => string
  tn: (key: OnbCountKey, count: number, params?: Record<string, string | number>) => string
  topic: (id: string) => string
} {
  const { i18n } = useTranslation()
  const lang = onbLang(i18n.language)
  return React.useMemo(() => ({
    lang,
    t: (key, params) => ot(lang, key, params),
    tn: (key, count, params) => otCount(lang, key, count, params),
    topic: id => topicLabel(lang, id) ?? id,
  }), [lang])
}
