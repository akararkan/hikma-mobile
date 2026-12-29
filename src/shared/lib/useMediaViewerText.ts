/* The viewer's and dots' new lines in the app's current language (English until translated; see mediaViewerStrings). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { mediaViewerLang, mvt, type MediaViewerKey } from './mediaViewerStrings'

export function useMediaViewerText(): (key: MediaViewerKey, params?: Record<string, string | number>) => string {
  const { i18n } = useTranslation()
  const lang = mediaViewerLang(i18n.language)
  return React.useCallback((key, params) => mvt(lang, key, params), [lang])
}
