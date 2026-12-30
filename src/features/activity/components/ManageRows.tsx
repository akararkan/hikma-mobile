/* =========================================================
   Your activity, manage page: rows, month headers, skeleton.

   - One row shape for the three tabs: [checkbox] 56 dp square
     thumbnail · title (my caption or my comment, two lines) · a
     quiet sub line · date and labels · "…" menu.
   - Mobile feed-style rows are SQUARE (owner rule 2026-12-26): the
     thumbnail has no radius. The checkbox, the badge and the
     "Under review" mark are round.
   - A text post has no picture: its first lines ARE the row, the
     tile keeps a quiet quote glyph so the rows line up.
   - An unavailable item is a calm muted row with one fixed line and
     a Remove button; it never says why (privacy) and never shows
     anyone's content.
   - Layout uses start/end; names and captions are bidi-isolated;
     each row is memoised and takes only stable props.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, IconButton, Skeleton, Text, Touchable, type IconName } from '@/shared/ui'
import { describeRow } from '../lib/manageRowText'
import { monthYearTitle } from '../lib/format'
import { useManageText } from '../lib/useManageText'
import type { ManageItem } from '../lib/manageWire'

export const MANAGE_ROW_MIN = 76
export const MANAGE_HEADER_H = 40
const THUMB = 56
const BADGE = 18

const isolate = (s: string) => `\u2068${s}\u2069`

function placeholderIcon(i: ManageItem): IconName {
  if (!i.available) return 'eyeOff'
  if (i.kind === 'comment' || i.kind === 'reply') return 'comment'
  if (i.kind === 'reel') return 'reels'
  if (i.kind === 'story') return 'image'
  return 'quote'
}

function badgeFor(i: ManageItem): IconName | null {
  if (!i.available) return null
  if (i.kind === 'reel') return 'play'
  if (i.kind === 'story') return 'clock'
  if (i.tab === 'likes' && i.kind === 'comment') return 'comment'
  return null
}

const Thumb = React.memo(function Thumb({ item }: { item: ManageItem }) {
  const t = useTheme()
  const c = t.colors
  const uri = item.available ? item.content?.thumbUrl : null
  const badge = badgeFor(item)
  return (
    <View style={{ width: THUMB, height: THUMB }}>
      {/* Square on purpose: a feed-style row (owner, 2026-12-26). */}
      <View style={[styles.thumb, { backgroundColor: c.surfaceSunken }]}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={uri} transition={0} accessibilityIgnoresInvertColors />
        ) : (
          <View style={styles.center}><Icon name={placeholderIcon(item)} size={20} color={c.textFaint} /></View>
        )}
      </View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: c.accent, borderColor: c.bg }]}>
          <Icon name={badge} size={10} color={c.textOnAccent} />
        </View>
      ) : null}
    </View>
  )
})

/** A round check, drawn here so it reads in both directions and at any text size. */
function Check({ checked }: { checked: boolean }) {
  const t = useTheme()
  const c = t.colors
  return (
    <View style={[styles.check, { borderColor: checked ? c.accent : c.borderStrong, backgroundColor: checked ? c.accent : 'transparent' }]}>
      {checked ? <Icon name="check" size={14} color={c.textOnAccent} /> : null}
    </View>
  )
}

export interface ManageRowProps {
  item: ManageItem
  selecting: boolean
  selected: boolean
  timeZone: string
  /** For "29 Dec" vs "29 Dec 2025"; changes rarely, so the memo holds. */
  nowDay: number
  /** A row can be picked unless the moderators removed it. */
  selectable: boolean
  onPress: (item: ManageItem) => void
  onMore: (item: ManageItem) => void
  onToggle: (item: ManageItem) => void
  onRemoveUnavailable: (item: ManageItem) => void
}

export const ManageRow = React.memo(function ManageRow({
  item, selecting, selected, timeZone, nowDay, selectable, onPress, onMore, onToggle, onRemoveUnavailable,
}: ManageRowProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr, lang } = useManageText()
  const text = React.useMemo(() => describeRow(lang, item, timeZone, nowDay), [lang, item, timeZone, nowDay])
  const muted = !item.available
  const review = item.reviewState === 'under_review'
  const metaTail = text.meta.filter(m => !(review && m === tr('manage.review.under')))

  const press = () => (selecting ? (selectable ? onToggle(item) : undefined) : onPress(item))
  const a11yState = selecting ? { checked: selected, disabled: !selectable } : undefined

  return (
    <View style={[styles.row, { paddingStart: t.layout.screenPadding, backgroundColor: selected ? c.accentSofter : 'transparent' }]}>
      <Touchable
        onPress={press}
        onLongPress={selecting || muted ? undefined : () => onMore(item)}
        feedback="dim"
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={a11yState}
        accessibilityLabel={selecting ? `${tr('manage.a11y.select', { name: text.title.slice(0, 60) })}. ${text.label}` : text.label}
        style={styles.main}
      >
        {selecting ? <Check checked={selected} /> : null}
        {muted ? (
          <View style={[styles.thumb, styles.center, { backgroundColor: c.surfaceSunken }]}><Icon name="eyeOff" size={20} color={c.textFaint} /></View>
        ) : <Thumb item={item} />}
        <View style={styles.body}>
          <Text variant="body" weight={muted ? '400' : '600'} tone={muted ? 'secondary' : 'default'} numberOfLines={2} align="ui">
            {muted ? text.title : isolate(text.title)}
          </Text>
          {text.subtitle ? <Text variant="footnote" tone="muted" numberOfLines={1} align="ui">{isolate(text.subtitle)}</Text> : null}
          <View style={styles.meta}>
            <Text variant="footnote" tone="muted" align="ui" style={styles.noShrink}>{text.date}</Text>
            {metaTail.map(m => (
              <React.Fragment key={m}>
                <Text variant="footnote" tone="muted" align="ui">·</Text>
                <Text variant="footnote" tone="muted" align="ui" numberOfLines={1} style={styles.shrink}>{m}</Text>
              </React.Fragment>
            ))}
            {review ? (
              <View style={[styles.mark, { borderColor: c.borderStrong }]}>
                <Text variant="micro" weight="700" tone="secondary" numberOfLines={1}>{tr('manage.review.under')}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Touchable>
      {!selecting ? (
        muted ? (
          <Touchable onPress={() => onRemoveUnavailable(item)} feedback="dim" accessibilityRole="button" accessibilityLabel={tr('manage.a11y.removeUnavailable')} style={styles.removeBtn}>
            <Text variant="subhead" weight="700" color={c.link}>{tr('manage.action.remove')}</Text>
          </Touchable>
        ) : (
          <IconButton name="more" size={20} onPress={() => onMore(item)} accessibilityLabel={tr('manage.a11y.more', { name: text.title.slice(0, 40) })} />
        )
      ) : <View style={styles.endGap} />}
    </View>
  )
})

/** Sticky, opaque month header: "December 2026". */
export const ManageMonthHeader = React.memo(function ManageMonthHeader({ title }: { title: string }) {
  const t = useTheme()
  return (
    <View accessibilityRole="header" style={[styles.header, { backgroundColor: t.colors.bg, paddingHorizontal: t.layout.screenPadding }]}>
      <Text variant="footnote" weight="600" tone="muted" align="ui">{title}</Text>
    </View>
  )
})

export const monthTitle = (key: string, unknownLabel: string) => (key === 'unknown' ? unknownLabel : monthYearTitle(key))

/** A skeleton row with the same height and shape as a real one. */
export const ManageSkeletonRow = React.memo(function ManageSkeletonRow() {
  const t = useTheme()
  return (
    <View style={[styles.row, { paddingStart: t.layout.screenPadding, paddingEnd: t.layout.screenPadding }]}>
      <Skeleton width={THUMB} height={THUMB} radius={0} />
      <View style={[styles.body, { gap: space.xs2 }]}>
        <Skeleton width="72%" height={14} radius={7} />
        <Skeleton width="48%" height={12} radius={6} />
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: MANAGE_ROW_MIN, gap: space.sm, paddingVertical: space.sm },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch' },
  body: { flex: 1, minWidth: 0, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minWidth: 0, flexWrap: 'wrap' },
  shrink: { flexShrink: 1 },
  noShrink: { flexShrink: 0 },
  thumb: { width: THUMB, height: THUMB, borderRadius: 0, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', bottom: -3, end: -3, width: BADGE, height: BADGE, borderRadius: BADGE / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  mark: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: space.xs2, paddingVertical: 1 },
  removeBtn: { minHeight: 44, minWidth: 64, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center' },
  endGap: { width: space.md },
  header: { minHeight: MANAGE_HEADER_H, justifyContent: 'center', paddingVertical: space.xs },
})
