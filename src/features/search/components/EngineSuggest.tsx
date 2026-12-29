/* =========================================================
   EngineSuggest — live suggestions while typing: tags, people,
   popular queries and (for the empty field) recent searches,
   each with its own icon so the kind is readable at a glance
   (spec §8.1, §9).

   The request is debounced (~150 ms) by the caller's `term` state
   and cancelled by TanStack Query when the key changes. `#x` is
   tags-only and `@x` people-only on the server; the row the user
   typed is always first, so Enter and a tap do the same thing.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Avatar, Divider, Icon, NumericText, Text, TouchableRow, type IconName } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useTabBarClearance } from '@/shared/hooks/useTabBarClearance'
import { useEngineSuggest } from '../hooks/engine'
import { useSearchText } from '../hooks/useSearchText'
import { isolate } from '../lib/highlight'
import type { EngineSuggestion } from '../types/engine'

const ICON: Record<EngineSuggestion['type'], IconName> = { TAG: 'hash', PERSON: 'person', QUERY: 'search', RECENT: 'history' }

export interface EngineSuggestProps {
  term: string
  onSubmit: (q: string) => void
  onTag: (key: string) => void
  onPerson: (id: string, handle: string) => void
}

export function EngineSuggest({ term, onSubmit, onTag, onPerson }: EngineSuggestProps) {
  const t = useTheme()
  const c = t.colors
  const { count } = useSearchText()
  const bottomPad = useTabBarClearance()
  const { suggestions, loading } = useEngineSuggest(term)

  const press = (sg: EngineSuggestion) => {
    if (sg.type === 'TAG' && sg.key) onTag(sg.key)
    else if (sg.type === 'PERSON' && sg.key) onPerson(sg.key, sg.text)
    else onSubmit(sg.text)
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: bottomPad }}>
      <TouchableRow onPress={() => onSubmit(term)} accessibilityLabel={`Search for ${term}`}>
        <View style={[styles.row, { paddingHorizontal: t.layout.screenPadding }]}>
          <Icon name="search" size={19} color={c.textMuted} />
          <Text variant="body" numberOfLines={1} style={styles.flex}>Search for <Text variant="bodyStrong">{isolate(term)}</Text></Text>
        </View>
      </TouchableRow>
      {suggestions.map(sg => (
        <View key={`${sg.type}:${sg.key ?? sg.text}`}>
          <Divider inset={t.layout.screenPadding} />
          <TouchableRow onPress={() => press(sg)} accessibilityLabel={`${sg.type === 'TAG' ? 'Tag' : sg.type === 'PERSON' ? 'Person' : 'Search'} ${sg.text}`}>
            <View style={[styles.row, { paddingHorizontal: t.layout.screenPadding }]}>
              {sg.type === 'PERSON' ? (
                <Avatar size={32} name={sg.text} seed={sg.key ?? sg.text} uri={sg.avatarUrl} />
              ) : (
                <View style={[styles.disc, { backgroundColor: sg.type === 'TAG' ? c.accentSoft : c.surfaceSunken }]}>
                  <Icon name={ICON[sg.type]} size={16} color={sg.type === 'TAG' ? c.accent : c.textMuted} />
                </View>
              )}
              <View style={styles.flex}>
                <Text variant="subhead" numberOfLines={1}>{sg.text}</Text>
                {sg.subtitle ? <Text variant="caption" tone="faint" caps={false} numberOfLines={1}>{sg.subtitle}</Text> : null}
              </View>
              {sg.type === 'TAG' && sg.count ? <NumericText variant="caption" tone="faint">{count(sg.count)}</NumericText> : null}
            </View>
          </TouchableRow>
        </View>
      ))}
      {!loading && !suggestions.length ? (
        <Text variant="footnote" tone="faint" align="center" style={{ paddingVertical: t.space.xl }}>Press search for all results</Text>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, height: 52 },
  flex: { flex: 1 },
  disc: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
})
