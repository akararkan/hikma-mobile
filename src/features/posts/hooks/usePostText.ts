/* The post-actions strings in the app's current language (English until translations are added; see ../lib/strings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { postLang, pt, ptCount, type PostCountKey, type PostKey, type PostLang } from '../lib/strings'

export function usePostText(): {
  lang: PostLang
  t: (key: PostKey, params?: Record<string, string | number>) => string
  tn: (key: PostCountKey, count: number, params?: Record<string, string | number>) => string
} {
  const { i18n } = useTranslation()
  const lang = postLang(i18n.language)
  return React.useMemo(() => ({
    lang,
    t: (key, params) => pt(lang, key, params),
    tn: (key, count, params) => ptCount(lang, key, count, params),
  }), [lang])
}
