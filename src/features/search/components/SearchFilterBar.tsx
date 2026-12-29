/* =========================================================
   SearchFilterBar — time / sort / language for the engine tabs
   (spec §6 "Filters"). Three chips, each opening an ActionSheet
   whose current value carries a check. A chip with a non-default
   value is selected, so an active filter is never invisible.
   ========================================================= */
import React from 'react'
import { Chip, ChipRail, ActionSheet, useSheetState } from '@/shared/ui'
import { useSearchText } from '../hooks/useSearchText'
import type { SearchStringKey } from '../lib/strings'
import {
  DEFAULT_FILTERS, type EngineFilters, type LanguageFilter, type SortFilter, type TimeFilter,
} from '../lib/tabs'

const TIME: TimeFilter[] = ['any', '24h', '7d', '30d']
const SORT: SortFilter[] = ['relevance', 'newest', 'most_liked']
const LANG: LanguageFilter[] = ['any', 'ar', 'ckb', 'kmr', 'en']
const LANG_NAME: Record<LanguageFilter, string> = { any: '', ar: 'العربية', ckb: 'کوردی', kmr: 'Kurmancî', en: 'English' }

type Which = 'time' | 'sort' | 'language'

export function SearchFilterBar({ value, onChange }: { value: EngineFilters; onChange: (f: EngineFilters) => void }) {
  const { s } = useSearchText()
  const sheet = useSheetState<Which>()

  const timeLabel = (v: TimeFilter) => s(`search.filter.time.${v}` as SearchStringKey)
  const sortLabel = (v: SortFilter) => s(`search.filter.sort.${v}` as SearchStringKey)
  const langLabel = (v: LanguageFilter) => (v === 'any' ? s('search.filter.language.any') : LANG_NAME[v])

  const which = sheet.payload
  const actions =
    which === 'time' ? TIME.map(v => ({ label: timeLabel(v), icon: value.time === v ? ('check' as const) : undefined, onPress: () => onChange({ ...value, time: v }) }))
    : which === 'sort' ? SORT.map(v => ({ label: sortLabel(v), icon: value.sort === v ? ('check' as const) : undefined, onPress: () => onChange({ ...value, sort: v }) }))
    : which === 'language' ? LANG.map(v => ({ label: langLabel(v), icon: value.language === v ? ('check' as const) : undefined, onPress: () => onChange({ ...value, language: v }) }))
    : []

  return (
    <>
      <ChipRail style={{ paddingVertical: 8 }}>
        <Chip label={value.time === DEFAULT_FILTERS.time ? s('search.filter.time') : timeLabel(value.time)} icon="clock" selected={value.time !== 'any'} onPress={() => sheet.open('time')} size="sm" />
        <Chip label={value.sort === DEFAULT_FILTERS.sort ? s('search.filter.sort') : sortLabel(value.sort)} icon="sort" selected={value.sort !== 'relevance'} onPress={() => sheet.open('sort')} size="sm" />
        <Chip label={value.language === DEFAULT_FILTERS.language ? s('search.filter.language') : langLabel(value.language)} icon="language" selected={value.language !== 'any'} onPress={() => sheet.open('language')} size="sm" />
      </ChipRail>
      <ActionSheet visible={sheet.visible} onClose={sheet.close} actions={actions} />
    </>
  )
}
