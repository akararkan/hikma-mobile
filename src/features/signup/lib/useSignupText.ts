/* The sign-up's text in the app's current language (English until translations are added; see lib/strings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import type { Msg } from './errors'
import { stCount, signupLang, st, hasSignupCountKey, type SignupCountKey, type SignupKey, type SignupLang } from './strings'
import { waitParts } from './time'

export function useSignupText(): {
  lang: SignupLang
  t: (key: SignupKey, params?: Record<string, string | number>) => string
  tn: (key: SignupCountKey, count: number, params?: Record<string, string | number>) => string
  /** A whole sentence from lib/errors.ts, plus "You can try again in 2 minutes." when the server said how long. */
  msg: (m: Msg) => string
  wait: (ms: number) => string
} {
  const { i18n } = useTranslation()
  const lang = signupLang(i18n.language)
  return React.useMemo(() => {
    const t = (key: SignupKey, params?: Record<string, string | number>) => st(lang, key, params)
    const tn = (key: SignupCountKey, count: number, params?: Record<string, string | number>) => stCount(lang, key, count, params)
    const wait = (ms: number) => { const w = waitParts(ms); return tn(w.key, w.count) }
    const msg = (m: Msg): string => {
      const line = hasSignupCountKey(m.key) ? tn(m.key, m.count ?? 0) : t(m.key as SignupKey)
      return m.retryAfterMs ? `${line} ${t('signup.limit.retryIn', { time: wait(m.retryAfterMs) })}` : line
    }
    return { lang, t, tn, msg, wait }
  }, [lang])
}
