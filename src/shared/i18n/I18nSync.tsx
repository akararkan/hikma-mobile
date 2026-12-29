import React from 'react'
import { useTheme } from '@/shared/theme/ThemeProvider'
import i18n, { languageFromWire } from '@/shared/i18n/index'
import { setApiLanguage } from '@/shared/api/http.js'

/** Keeps i18next on the theme's language (the single source of truth). */
export function I18nSync() {
  const { language } = useTheme()
  React.useEffect(() => {
    const next = languageFromWire(language)
    if (i18n.language !== next) void i18n.changeLanguage(next)
    /* Server-side error texts (chat, groups, locations) follow the same language — see http.js. */
    setApiLanguage(next)
  }, [language])
  return null
}
