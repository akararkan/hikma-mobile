/* =========================================================
   SortFilterBar + SortFilterSheet — the ONE bar and the ONE
   sheet for sorted, filtered lists (docs/fixes/BRIEF.md §5.1,
   §5.2). Comments and Activity pass config, not code.

   · Bar (Activity): rounded sort and filter chips, a count badge on
     Filters (the sort is not counted), one removable chip per active
     filter, Clear (keeps the sort).
   · Link (post comments): a plain "Most relevant ▾" text link, no
     box and no filters (owner, 2026-12-26: filters are for Activity;
     boxed rectangle buttons on comments looked bad).
   · Sheet: sort radios apply at once and close; filter radios
     apply at once; the date range has its own Apply.
   · Navy + neutrals, never yellow. Radios are real radios with
     labels; the badge is read as "Filters, 2 active".
   ========================================================= */
import React from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { Icon, Sheet, Text, Touchable } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { announce } from '@/shared/theme/announce'
import { SURFACES, normalize, type SortMode, type SurfaceConfig, type SurfaceName } from '@/shared/lib/sortFilter'
import type { SortFilterApi } from '@/shared/lib/useSortFilter'

/* English only for now (owner, 2026-12-26). One table, so the catalog move is one edit. */
const TEXT = {
  sort: { newest: 'Newest', relevant: 'Relevant', oldest: 'Oldest' } as Record<SortMode, string>,
  sortBy: 'Sort',
  filters: 'Filters',
  clear: 'Clear',
  title: 'Sort and filter',
  sortTitle: 'Sort comments',
  dates: 'Date range',
  from: 'From (YYYY-MM-DD)',
  to: 'To (YYYY-MM-DD)',
  apply: 'Apply',
  clearDates: 'Any date',
  presets: [['Today', 0], ['Last 7 days', 6], ['Last 30 days', 29]] as const,
  remove: 'Remove filter',
  active: (n: number) => `${n} active`,
  showing: (label: string) => `Showing ${label.toLowerCase()} first`,
}

export interface SortFilterLabels {
  /** Per-surface names for sorts (Activity calls Relevant "Most engaged", decision 5). */
  sort?: Partial<Record<SortMode, string>>
  /** One line under a sort in the sheet, saying what it shows. */
  hints?: Partial<Record<SortMode, string>>
  /** Group titles, e.g. { scope: 'Show' }. */
  groups?: Record<string, string>
  /** Value labels, e.g. { scope: { all: 'All', following: 'People I follow', mine: 'Mine' } }. */
  values?: Record<string, Record<string, string>>
}

/** A local calendar day, YYYY-MM-DD, `back` days before today (the user's own time zone, DST-safe). */
function localDay(back: number): string {
  const now = new Date()
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const sortLabel = (m: SortMode, l?: SortFilterLabels) => l?.sort?.[m] ?? TEXT.sort[m]
const valueLabel = (name: string, v: string, l?: SortFilterLabels) => l?.values?.[name]?.[v] ?? v

export function SortFilterBar({ surface, sf, labels, onOpen, values }: {
  surface: SurfaceName
  sf: SortFilterApi
  labels?: SortFilterLabels
  onOpen: () => void
  /** The filter values this screen offers (a tab without a filter offers none of it). */
  values?: Readonly<Record<string, readonly string[]>>
}) {
  const t = useTheme()
  const c = t.colors
  const defaults = normalize(surface, {})
  const chips = Object.keys(defaults.filters).filter(k => sf.state.filters[k] !== defaults.filters[k] && (!values || values[k]?.includes(sf.state.filters[k]!)))
  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        <Touchable onPress={onOpen} feedback="dim" accessibilityRole="button" accessibilityLabel={`${TEXT.sortBy}: ${sortLabel(sf.state.sort, labels)}`} style={[styles.btn, { backgroundColor: c.surfaceSunken }]}>
          <Icon name="sort" size={16} color={c.accent} />
          <Text variant="subhead" weight="600" color={c.text}>{sortLabel(sf.state.sort, labels)}</Text>
        </Touchable>
        <Touchable onPress={onOpen} feedback="dim" accessibilityRole="button" accessibilityLabel={sf.active ? `${TEXT.filters}, ${TEXT.active(sf.active)}` : TEXT.filters} style={[styles.btn, { backgroundColor: sf.active ? c.accentSoft : c.surfaceSunken }]}>
          <Icon name="filter" size={16} color={c.accent} />
          <Text variant="subhead" weight="600" color={c.text}>{TEXT.filters}</Text>
          {sf.active ? (
            <View style={[styles.badge, { backgroundColor: c.accent }]}>
              <Text variant="micro" weight="700" color={c.textOnAccent}>{String(sf.active)}</Text>
            </View>
          ) : null}
        </Touchable>
        {sf.active ? (
          <Touchable onPress={sf.clear} feedback="dim" accessibilityRole="button" accessibilityLabel={TEXT.clear} style={styles.clear}>
            <Text variant="subhead" weight="600" color={c.link}>{TEXT.clear}</Text>
          </Touchable>
        ) : null}
      </View>
      {chips.length || (sf.state.from && sf.state.to) ? (
        <View style={styles.chips}>
          {chips.map(k => (
            <Touchable key={k} onPress={() => sf.setFilter(k, defaults.filters[k]!)} feedback="dim" accessibilityRole="button"
              accessibilityLabel={`${TEXT.remove}: ${valueLabel(k, sf.state.filters[k]!, labels)}`} style={[styles.chip, { backgroundColor: c.accentSoft }]}>
              <Text variant="caption" weight="600" color={c.accentText}>{valueLabel(k, sf.state.filters[k]!, labels)}</Text>
              <Icon name="close" size={14} color={c.accentText} />
            </Touchable>
          ))}
          {sf.state.from && sf.state.to ? (
            <Touchable onPress={() => sf.setDates(null, null)} feedback="dim" accessibilityRole="button"
              accessibilityLabel={`${TEXT.remove}: ${sf.state.from} – ${sf.state.to}`} style={[styles.chip, { backgroundColor: c.accentSoft }]}>
              <Text variant="caption" weight="600" color={c.accentText}>{`${sf.state.from} – ${sf.state.to}`}</Text>
              <Icon name="close" size={14} color={c.accentText} />
            </Touchable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

/** The sort as a plain text link with a chevron ("Most relevant ▾"), the way Facebook sorts comments. */
export function SortLink({ sf, labels, onOpen }: { sf: SortFilterApi; labels?: SortFilterLabels; onOpen: () => void }) {
  const t = useTheme()
  const c = t.colors
  const label = sortLabel(sf.state.sort, labels)
  return (
    <Touchable onPress={onOpen} feedback="dim" hitSlop={10} accessibilityRole="button" accessibilityLabel={`${TEXT.sortBy}: ${label}`} style={styles.link}>
      <Text variant="subhead" weight="600" color={c.textMuted}>{label}</Text>
      <Icon name="down" size={14} color={c.textMuted} />
    </Touchable>
  )
}

function Radio({ selected, label, hint, onPress }: { selected: boolean; label: string; hint?: string; onPress: () => void }) {
  const t = useTheme()
  const c = t.colors
  return (
    <Touchable onPress={onPress} feedback="dim" accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={hint ? `${label}. ${hint}` : label} style={styles.radioRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" weight={selected ? '600' : '400'} color={c.text}>{label}</Text>
        {hint ? <Text variant="footnote" tone="muted">{hint}</Text> : null}
      </View>
      <View style={[styles.radio, { borderColor: selected ? c.accent : c.borderStrong }]}>
        {selected ? <View style={[styles.radioDot, { backgroundColor: c.accent }]} /> : null}
      </View>
    </Touchable>
  )
}

export function SortFilterSheet({ visible, onClose, surface, sf, labels, allowed, values, sortOnly }: {
  visible: boolean
  onClose: () => void
  surface: SurfaceName
  sf: SortFilterApi
  labels?: SortFilterLabels
  /** The sorts this screen offers now (Relevant only on a tab with a score). */
  allowed?: readonly SortMode[]
  /** The filter values this screen offers; a group with fewer than two is not shown. */
  values?: Readonly<Record<string, readonly string[]>>
  /** Sort only, no filters or dates (post comments). */
  sortOnly?: boolean
}) {
  const t = useTheme()
  const c = t.colors
  const cfg: SurfaceConfig = SURFACES[surface]
  const sorts = cfg.sorts.filter(m => !allowed || allowed.includes(m))
  const [from, setFrom] = React.useState(sf.state.from ?? '')
  const [to, setTo] = React.useState(sf.state.to ?? '')

  return (
    <Sheet visible={visible} onClose={onClose} title={sortOnly ? TEXT.sortTitle : TEXT.title} maxHeightRatio={0.85}>
      <View style={{ gap: space.md, paddingBottom: space.lg, paddingHorizontal: space.xl }} accessibilityRole="radiogroup">
        {sorts.length > 1 && !sortOnly ? <Text variant="caption" tone="muted">{TEXT.sortBy}</Text> : null}
        {sorts.length > 1 && sorts.map(m => (
          <Radio key={m} selected={sf.state.sort === m} label={sortLabel(m, labels)} hint={labels?.hints?.[m]} onPress={() => {
            sf.setSort(m); announce(TEXT.showing(sortLabel(m, labels))); onClose()
          }} />
        ))}
        {!sortOnly && Object.entries(cfg.filters).map(([name, all]) => {
          const offered = values ? all.filter(v => values[name]?.includes(v)) : all
          return offered.length < 2 ? null : (
          <View key={name} style={{ gap: space.xs }} accessibilityRole="radiogroup">
            <Text variant="caption" tone="muted">{labels?.groups?.[name] ?? name}</Text>
            {offered.map(v => (
              <Radio key={v} selected={sf.state.filters[name] === v} label={valueLabel(name, v, labels)} onPress={() => sf.setFilter(name, v)} />
            ))}
          </View>
          )
        })}
        {cfg.dates && !sortOnly ? (
          <View style={{ gap: space.sm }}>
            <Text variant="caption" tone="muted">{TEXT.dates}</Text>
            <View style={styles.chips}>
              {TEXT.presets.map(([label, back]) => {
                const f = localDay(back), to2 = localDay(0)
                const on = sf.state.from === f && sf.state.to === to2
                return (
                  <Touchable key={label} onPress={() => { setFrom(f); setTo(to2); sf.setDates(f, to2); onClose() }} feedback="dim"
                    accessibilityRole="button" accessibilityState={{ selected: on }}
                    style={[styles.chip, { backgroundColor: on ? c.accent : c.surfaceSunken }]}>
                    <Text variant="caption" weight="600" color={on ? c.textOnAccent : c.text}>{label}</Text>
                  </Touchable>
                )
              })}
            </View>
            <View style={styles.dateRow}>
              <TextInput value={from} onChangeText={setFrom} placeholder={TEXT.from} placeholderTextColor={c.placeholder} accessibilityLabel={TEXT.from}
                autoCorrect={false} inputMode="numeric" maxLength={10} style={[styles.date, { color: c.text, borderColor: c.border }]} />
              <TextInput value={to} onChangeText={setTo} placeholder={TEXT.to} placeholderTextColor={c.placeholder} accessibilityLabel={TEXT.to}
                autoCorrect={false} inputMode="numeric" maxLength={10} style={[styles.date, { color: c.text, borderColor: c.border }]} />
            </View>
            <View style={styles.dateRow}>
              <Touchable onPress={() => { sf.setDates(from || null, to || null); onClose() }} feedback="dim" accessibilityRole="button" style={[styles.apply, { backgroundColor: c.accent }]}>
                <Text variant="subhead" weight="700" color={c.textOnAccent}>{TEXT.apply}</Text>
              </Touchable>
              <Touchable onPress={() => { setFrom(''); setTo(''); sf.setDates(null, null) }} feedback="dim" accessibilityRole="button" style={styles.clear}>
                <Text variant="subhead" weight="600" color={c.link}>{TEXT.clearDates}</Text>
              </Touchable>
            </View>
          </View>
        ) : null}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs, paddingVertical: space.xs },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  /* Round chips, not boxes: no-radius is for feed cards only (owner, 2026-12-26). */
  btn: { flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 34, paddingHorizontal: space.md, borderRadius: radius.pill },
  badge: { minWidth: 18, height: 18, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: space.xs },
  clear: { height: 34, paddingHorizontal: space.sm, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 30, paddingHorizontal: space.md, borderRadius: radius.pill },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  radio: { width: 22, height: 22, borderWidth: 2, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6 },
  dateRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  date: { flex: 1, height: 42, paddingHorizontal: space.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.field },
  apply: { height: 42, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
})
