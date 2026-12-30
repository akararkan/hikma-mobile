/* =========================================================
   Your activity, manage page: the chip row and its sheets.

     [Newest ▾] [Type ▾] [Dates ▾]                    [Select]
     [Reels ×] [Last 7 days ×] Clear filters

   - Three round chips open three small sheets (sort, type, dates).
     The sheet closes when a choice is made; "Custom range" has its
     own Apply, and says why a range was refused.
   - A chosen type or date range shows as a removable chip below;
     "Clear filters" removes both and keeps the sort.
   - Navy and neutrals only, never yellow. Chips are round (the
     "square" rule is for feed cards). Layout uses start/end.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { Icon, Sheet, Text, Touchable, useSheetState } from '@/shared/ui'
import { announce } from '@/shared/theme/announce'
import {
  activeChips, clearChips, customRange, presetRange, removeChip, TYPE_VALUES,
  type ChipId, type ManageFilters as Filters, type ManageSort,
} from '../lib/manageFilters'
import type { ManageTab } from '../lib/manageWire'
import { useManageText } from '../lib/useManageText'
import type { ManageKey } from '../lib/manageStrings'

export const typeLabelKey = (v: string): ManageKey => `manage.type.${v}` as ManageKey

function Radio({ selected, label, onPress }: { selected: boolean; label: string; onPress: () => void }) {
  const t = useTheme()
  const c = t.colors
  return (
    <Touchable onPress={onPress} feedback="dim" accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label} style={styles.radioRow}>
      <Text variant="body" weight={selected ? '600' : '400'} align="ui" style={styles.flex}>{label}</Text>
      <View style={[styles.radio, { borderColor: selected ? c.accent : c.borderStrong }]}>
        {selected ? <View style={[styles.radioDot, { backgroundColor: c.accent }]} /> : null}
      </View>
    </Touchable>
  )
}

function ChipButton({ label, active, onPress, accessibilityLabel }: { label: string; active?: boolean; onPress: () => void; accessibilityLabel: string }) {
  const t = useTheme()
  const c = t.colors
  return (
    <Touchable onPress={onPress} feedback="dim" accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={[styles.chipBtn, { backgroundColor: active ? c.accentSoft : c.surfaceSunken }]}>
      <Text variant="subhead" weight="600" color={active ? c.accentText : c.text} numberOfLines={1}>{label}</Text>
      <Icon name="down" size={14} color={active ? c.accentText : c.textMuted} />
    </Touchable>
  )
}

export interface ManageFilterBarProps {
  tab: ManageTab
  filters: Filters
  onChange: (f: Filters) => void
  selecting: boolean
  onSelect: () => void
  timeZone: string
}

export function ManageFilterBar({ tab, filters, onChange, selecting, onSelect, timeZone }: ManageFilterBarProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useManageText()
  const sortSheet = useSheetState()
  const typeSheet = useSheetState()
  const dateSheet = useSheetState()

  const chips = activeChips(tab, filters)
  const sortLabel = tr(filters.sort === 'asc' ? 'manage.sort.asc' : 'manage.sort.desc')
  const typeLabel = filters.type ? tr(typeLabelKey(filters.type)) : tr('manage.filter.type')
  const dateLabel = filters.range ? dateChipLabel(filters.range, tr) : tr('manage.filter.dates')
  const chipName = (id: ChipId) => (id === 'type' ? typeLabel : dateLabel)

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <ChipButton label={sortLabel} onPress={sortSheet.open} accessibilityLabel={`${tr('manage.sort')}: ${sortLabel}`} />
          <ChipButton label={typeLabel} active={!!filters.type} onPress={typeSheet.open} accessibilityLabel={`${tr('manage.filter.type')}: ${filters.type ? typeLabel : tr('manage.type.all')}`} />
          <ChipButton label={dateLabel} active={!!filters.range} onPress={dateSheet.open} accessibilityLabel={`${tr('manage.filter.dates')}: ${filters.range ? dateLabel : tr('manage.dates.any')}`} />
        </ScrollView>
        {!selecting ? (
          <Touchable onPress={onSelect} feedback="dim" accessibilityRole="button" accessibilityLabel={tr('manage.select')} style={styles.select}>
            <Text variant="subhead" weight="700" color={c.link}>{tr('manage.select')}</Text>
          </Touchable>
        ) : null}
      </View>

      {chips.length ? (
        <View style={styles.chips}>
          {chips.map(id => (
            <Touchable key={id} onPress={() => onChange(removeChip(filters, id))} feedback="dim" accessibilityRole="button"
              accessibilityLabel={tr('manage.filter.remove', { name: chipName(id) })} style={[styles.chip, { backgroundColor: c.accentSoft }]}>
              <Text variant="caption" weight="600" color={c.accentText} numberOfLines={1}>{chipName(id)}</Text>
              <Icon name="close" size={14} color={c.accentText} />
            </Touchable>
          ))}
          <Touchable onPress={() => onChange(clearChips(filters))} feedback="dim" accessibilityRole="button" accessibilityLabel={tr('manage.filter.clear')} style={styles.clear}>
            <Text variant="subhead" weight="600" color={c.link}>{tr('manage.filter.clear')}</Text>
          </Touchable>
        </View>
      ) : null}

      <Sheet visible={sortSheet.visible} onClose={sortSheet.close} title={tr('manage.sort')}>
        <View style={styles.sheetBody} accessibilityRole="radiogroup">
          {(['desc', 'asc'] as ManageSort[]).map(s => (
            <Radio key={s} selected={filters.sort === s} label={tr(s === 'desc' ? 'manage.sort.desc' : 'manage.sort.asc')}
              onPress={() => { onChange({ ...filters, sort: s }); announce(tr(s === 'desc' ? 'manage.sort.desc' : 'manage.sort.asc')); sortSheet.close() }} />
          ))}
        </View>
      </Sheet>

      <Sheet visible={typeSheet.visible} onClose={typeSheet.close} title={tr('manage.filter.type')}>
        <View style={styles.sheetBody} accessibilityRole="radiogroup">
          <Radio selected={!filters.type} label={tr('manage.type.all')} onPress={() => { onChange({ ...filters, type: null }); typeSheet.close() }} />
          {TYPE_VALUES[tab].map(v => (
            <Radio key={v} selected={filters.type === v} label={tr(typeLabelKey(v))} onPress={() => { onChange({ ...filters, type: v }); typeSheet.close() }} />
          ))}
        </View>
      </Sheet>

      <DatesSheet visible={dateSheet.visible} onClose={dateSheet.close} filters={filters} onChange={onChange} timeZone={timeZone} />
    </View>
  )
}

function dateChipLabel(r: NonNullable<Filters['range']>, tr: ReturnType<typeof useManageText>['t']): string {
  if (r.preset === 'last7') return tr('manage.dates.last7')
  if (r.preset === 'last30') return tr('manage.dates.last30')
  if (r.preset === 'thisYear') return tr('manage.dates.thisYear')
  return `${r.fromDay} – ${r.toDay}`
}

function DatesSheet({ visible, onClose, filters, onChange, timeZone }: {
  visible: boolean; onClose: () => void; filters: Filters; onChange: (f: Filters) => void; timeZone: string
}) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useManageText()
  const [from, setFrom] = React.useState(filters.range?.preset === 'custom' ? filters.range.fromDay : '')
  const [to, setTo] = React.useState(filters.range?.preset === 'custom' ? filters.range.toDay : '')
  const [invalid, setInvalid] = React.useState(false)
  const now = () => Date.now()

  const pick = (preset: 'last7' | 'last30' | 'thisYear') => {
    onChange({ ...filters, range: presetRange(preset, now(), timeZone) })
    announce(tr(`manage.dates.${preset}` as ManageKey))
    onClose()
  }
  const apply = () => {
    const r = customRange(from, to)
    if (!r) { setInvalid(true); announce(tr('manage.dates.invalid')); return }
    setInvalid(false)
    onChange({ ...filters, range: r })
    onClose()
  }
  const cur = filters.range?.preset
  const input = [styles.date, { color: c.text, borderColor: invalid ? c.danger : c.border }]
  return (
    <Sheet visible={visible} onClose={onClose} title={tr('manage.filter.dates')}>
      <View style={styles.sheetBody}>
        <View accessibilityRole="radiogroup">
          <Radio selected={!filters.range} label={tr('manage.dates.any')} onPress={() => { onChange({ ...filters, range: null }); onClose() }} />
          <Radio selected={cur === 'last7'} label={tr('manage.dates.last7')} onPress={() => pick('last7')} />
          <Radio selected={cur === 'last30'} label={tr('manage.dates.last30')} onPress={() => pick('last30')} />
          <Radio selected={cur === 'thisYear'} label={tr('manage.dates.thisYear')} onPress={() => pick('thisYear')} />
        </View>
        <Text variant="caption" tone="muted" align="ui" style={{ marginTop: space.sm }}>{tr('manage.dates.custom')}</Text>
        <View style={styles.dateRow}>
          <TextInput value={from} onChangeText={(v) => { setFrom(v); setInvalid(false) }} placeholder={tr('manage.dates.from')} placeholderTextColor={c.placeholder}
            accessibilityLabel={tr('manage.dates.from')} autoCorrect={false} autoCapitalize="none" inputMode="numeric" maxLength={10} style={input} />
          <TextInput value={to} onChangeText={(v) => { setTo(v); setInvalid(false) }} placeholder={tr('manage.dates.to')} placeholderTextColor={c.placeholder}
            accessibilityLabel={tr('manage.dates.to')} autoCorrect={false} autoCapitalize="none" inputMode="numeric" maxLength={10} style={input} />
        </View>
        {invalid ? <Text variant="footnote" tone="danger" align="ui" accessibilityLiveRegion="polite">{tr('manage.dates.invalid')}</Text> : null}
        <Touchable onPress={apply} feedback="dim" accessibilityRole="button" accessibilityLabel={tr('manage.dates.apply')} style={[styles.apply, { backgroundColor: c.accent }]}>
          <Text variant="subhead" weight="700" color={c.textOnAccent}>{tr('manage.dates.apply')}</Text>
        </Touchable>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: space.xs, paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  scroll: { gap: space.sm, alignItems: 'center', paddingEnd: space.sm },
  chipBtn: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.pill },
  select: { minHeight: 34, paddingHorizontal: space.sm, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 30, paddingHorizontal: space.md, borderRadius: radius.pill },
  clear: { minHeight: 30, paddingHorizontal: space.sm, justifyContent: 'center' },
  sheetBody: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xs },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  radio: { width: 22, height: 22, borderWidth: 2, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6 },
  dateRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  date: { flex: 1, minHeight: 44, paddingHorizontal: space.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.field },
  apply: { minHeight: 44, marginTop: space.sm, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
})
