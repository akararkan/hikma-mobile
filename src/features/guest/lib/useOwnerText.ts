/* The owner switches' text in the app's current language (see lib/ownerStrings.ts). */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ownerTextFor, type OwnerKey } from './ownerStrings'

export function useOwnerText(): (key: OwnerKey) => string {
  const { i18n } = useTranslation()
  const language = i18n.language
  return React.useCallback((key: OwnerKey) => ownerTextFor(language, key), [language])
}
