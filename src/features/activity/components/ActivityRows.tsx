/* =========================================================
   Your activity: rows, grid cells and section headers (brief §6.5, §7).

   - No sentence is built from pieces. What a row IS comes from the
     layout and a small type badge on the thumbnail (heart, play,
     speech bubble), not from "You liked X's post".
   - One thumbnail rule: 56 dp square, radius 12, centre crop, space
     reserved so nothing jumps; a flat sunken tile while it loads.
   - Names, captions and search terms are bidi-isolated, so a Latin
     name inside Arabic text does not reorder the punctuation around it.
   - Unavailable content gets a neutral tile and one fixed line, and
     never says why.
   Each row is memoised and takes only stable props.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, IconButton, Skeleton, Text, Touchable, VerifiedMark, type IconName } from '@/shared/ui'
import type { SectionKey } from '../lib/activityDays'
import { fullDateTime, rowTime } from '../lib/format'
import { useActivityText } from '../lib/useActivityText'
import type { ActivityEntry } from '../services/v2'

export const ROW_MIN_HEIGHT = 72
export const HEADER_HEIGHT = 40
const THUMB = 56
const BADGE = 18

/** First-strong isolate: keeps mixed-script names and terms from reordering their surroundings (brief §17.1). */
export const isolate = (s: string) => `\u2068${s}\u2069`
const firstLine = (s?: string | null) => (s ?? '').split(/\r?\n/).find(l => l.trim())?.trim() ?? ''

export interface RowProps {
  entry: ActivityEntry
  section: SectionKey
  timeZone: string
  onOpen: (e: ActivityEntry) => void
  onMore: (e: ActivityEntry) => void
}

function badgeFor(e: ActivityEntry): { icon: IconName; tone: 'like' | 'accent' } {
  if (e.category === 'likes') return { icon: 'heart', tone: 'like' }
  if (e.category === 'comments') return { icon: 'comment', tone: 'accent' }
  if (e.category === 'posts') return { icon: 'eye', tone: 'accent' }
  return { icon: 'play', tone: 'accent' }
}

/** The glyph for a tile with no picture: a text post, a paper, a question, a reel still processing, or gone. */
function placeholderIcon(e: ActivityEntry): IconName {
  if (!e.available) return 'eyeOff'
  switch (e.content?.kind) {
    case 'reel': return 'reels'
    case 'research': return 'research'
    case 'question': return 'qna'
    default: return 'quote'
  }
}

/** 56 dp thumbnail with its type badge; the space is reserved before the image arrives. */
const Thumb = React.memo(function Thumb({ entry, size = THUMB }: { entry: ActivityEntry; size?: number }) {
  const t = useTheme()
  const c = t.colors
  const uri = entry.available ? entry.content?.thumbUrl : null
  const badge = badgeFor(entry)
  const progress = entry.view && entry.content?.durationMs ? Math.min(1, entry.view.watchMs / entry.content.durationMs) : null
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.thumb, { width: size, height: size, backgroundColor: c.surfaceSunken }]}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={uri} transition={0} accessibilityIgnoresInvertColors />
        ) : (
          <View style={styles.center}>
            <Icon name={placeholderIcon(entry)} size={20} color={c.textFaint} />
          </View>
        )}
        {progress != null && entry.available ? (
          <View style={[styles.progressTrack, { backgroundColor: c.scrim }]}>
            <View style={{ width: `${Math.round(progress * 100)}%`, height: 3, backgroundColor: c.accent }} />
          </View>
        ) : null}
      </View>
      {entry.available ? (
        <View style={[styles.badge, { backgroundColor: badge.tone === 'like' ? c.like : c.accent, borderColor: c.surface }]}>
          <Icon name={badge.icon} size={10} color={c.textOnAccent} />
        </View>
      ) : null}
    </View>
  )
})

function AuthorLine({ entry, time, extra }: { entry: ActivityEntry; time: string; extra?: string | null }) {
  const t = useTheme()
  const a = entry.content?.author
  return (
    <View style={styles.metaRow}>
      {a?.name ? (
        <>
          <Text variant="footnote" tone="secondary" numberOfLines={1} style={styles.shrink} align="ui">{isolate(a.name)}</Text>
          {a.verified ? <VerifiedMark size={12} /> : null}
          <Text variant="footnote" tone="muted" align="ui">·</Text>
        </>
      ) : null}
      <Text variant="footnote" tone="muted" numberOfLines={1} align="ui" style={styles.noShrink}>{time}</Text>
      {extra ? (
        <>
          <Text variant="footnote" tone="muted" align="ui">·</Text>
          <Icon name="refresh" size={11} color={t.colors.textMuted} />
          <Text variant="footnote" tone="muted" align="ui" style={styles.noShrink}>{extra}</Text>
        </>
      ) : null}
    </View>
  )
}

/** Reel, post and like rows: thumbnail · caption (or the author's name) · author · time · overflow. */
export const ContentRow = React.memo(function ContentRow({ entry, section, timeZone, onOpen, onMore }: RowProps) {
  const t = useTheme()
  const { t: tr, tn } = useActivityText()
  const time = rowTime(entry.at, section, timeZone)
  if (!entry.available) return <UnavailableRow entry={entry} section={section} timeZone={timeZone} onOpen={onOpen} onMore={onMore} />
  const a = entry.content?.author
  const caption = firstLine(entry.content?.caption)
  const title = caption || a?.name || ''
  const again = entry.view && entry.view.count > 1 ? `×${entry.view.count}` : null
  const kindKey = entry.category === 'likes' ? 'activity.a11y.like' : entry.content?.kind === 'reel' ? 'activity.a11y.reel' : 'activity.a11y.post'
  const pct = entry.view && entry.content?.durationMs ? Math.round(Math.min(1, entry.view.watchMs / entry.content.durationMs) * 100) : null
  const label = [
    tr(kindKey, { author: a?.name ?? '', time: fullDateTime(entry.at, timeZone) }),
    entry.view && entry.view.count > 1 ? tn('activity.watchedTimes', entry.view.count) : null,
    pct != null ? tr('activity.a11y.progress', { percent: pct }) : null,
    caption || null,
  ].filter(Boolean).join(', ')
  return (
    <View style={[styles.row, { paddingStart: t.layout.screenPadding }]}>
    <Touchable onPress={() => onOpen(entry)} onLongPress={() => onMore(entry)} feedback="dim" accessibilityRole="button" accessibilityLabel={label}
      style={styles.main}>
      <Thumb entry={entry} />
      <View style={styles.body}>
        <Text variant="body" weight="600" numberOfLines={1} align="ui">{isolate(title)}</Text>
        <AuthorLine entry={entry} time={time} extra={again} />
      </View>
    </Touchable>
      <IconButton name="more" accessibilityLabel={tr('activity.moreFor', { name: (title || time).slice(0, 40) })} onPress={() => onMore(entry)} size={20} />
    </View>
  )
})

/** My comment first (up to two lines), the post it is on underneath, muted. */
export const CommentRow = React.memo(function CommentRow({ entry, section, timeZone, onOpen, onMore }: RowProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useActivityText()
  const time = rowTime(entry.at, section, timeZone)
  const text = entry.comment?.text ?? ''
  const parent = entry.available ? entry.content : null
  const parentLine = parent ? [parent.author?.name, firstLine(parent.caption)].filter(Boolean).join(' · ') : tr('activity.unavailableParent')
  return (
    <View style={[styles.row, { paddingStart: t.layout.screenPadding }]}>
    <Touchable onPress={() => onOpen(entry)} onLongPress={() => onMore(entry)} feedback="dim" accessibilityRole="button"
      accessibilityLabel={tr('activity.a11y.comment', { text, time: fullDateTime(entry.at, timeZone) })}
      style={styles.main}>
      {entry.available ? <Thumb entry={entry} size={48} /> : <View style={[styles.thumb, styles.tile, { width: 48, height: 48, backgroundColor: c.surfaceSunken }]}><Icon name="eyeOff" size={18} color={c.textFaint} /></View>}
      <View style={styles.body}>
        <Text variant="body" numberOfLines={2} align="ui">{isolate(text)}</Text>
        <View style={styles.metaRow}>
          <Icon name="reply" size={12} color={c.textMuted} />
          <Text variant="footnote" tone="muted" numberOfLines={1} style={styles.shrink} align="ui">{isolate(parentLine)}</Text>
          <Text variant="footnote" tone="muted" align="ui">·</Text>
          <Text variant="footnote" tone="muted" align="ui" style={styles.noShrink}>{time}</Text>
        </View>
      </View>
    </Touchable>
      <IconButton name="more" accessibilityLabel={tr('activity.moreFor', { name: text.slice(0, 40) })} onPress={() => onMore(entry)} size={20} />
    </View>
  )
})

/** A search term: clock tile · the term · time · a remove button (48 dp). Tapping searches again. */
export const SearchRow = React.memo(function SearchRow({ entry, section, timeZone, onOpen, onMore }: RowProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useActivityText()
  if (!entry.available || !entry.search) return <UnavailableRow entry={entry} section={section} timeZone={timeZone} onOpen={onOpen} onMore={onMore} />
  const term = entry.search?.term ?? ''
  const shown = entry.search?.kind === 'hashtag' && !term.startsWith('#') ? `#${term}` : term
  const time = rowTime(entry.at, section, timeZone)
  return (
    <View style={[styles.row, styles.searchRow, { paddingStart: t.layout.screenPadding }]}>
    <Touchable onPress={() => onOpen(entry)} feedback="dim" accessibilityRole="button"
      accessibilityLabel={tr('activity.a11y.search', { term: shown, time: fullDateTime(entry.at, timeZone) })}
      style={styles.main}>
      <View style={[styles.iconTile, { backgroundColor: c.surfaceSunken }]}>
        <Icon name={entry.search?.kind === 'hashtag' ? 'hash' : 'clock'} size={18} color={c.textSecondary} />
      </View>
      <View style={styles.body}>
        <Text variant="body" numberOfLines={1} align="ui">{isolate(shown)}</Text>
        <Text variant="footnote" tone="muted" align="ui">{time}</Text>
      </View>
    </Touchable>
      <IconButton name="close" accessibilityLabel={tr('activity.removeSearch', { term: shown.slice(0, 40) })} onPress={() => onMore(entry)} size={20} />
    </View>
  )
})

/** Content that is gone, hidden or private: a neutral tile and one fixed line. Never says why. */
export const UnavailableRow = React.memo(function UnavailableRow({ entry, section, timeZone, onOpen, onMore }: RowProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useActivityText()
  const time = rowTime(entry.at, section, timeZone)
  return (
    <View style={[styles.row, { paddingStart: t.layout.screenPadding }]}>
    <Touchable onPress={() => onOpen(entry)} feedback="dim" accessibilityRole="button"
      accessibilityLabel={tr('activity.a11y.unavailable', { time: fullDateTime(entry.at, timeZone) })}
      style={styles.main}>
      <View style={[styles.thumb, styles.tile, { width: THUMB, height: THUMB, backgroundColor: c.surfaceSunken }]}>
        <Icon name="eyeOff" size={20} color={c.textFaint} />
      </View>
      <View style={styles.body}>
        <Text variant="body" tone="secondary" numberOfLines={1} align="ui">{tr('activity.unavailable')}</Text>
        <Text variant="footnote" tone="muted" align="ui">{time}</Text>
      </View>
    </Touchable>
      <IconButton name="close" accessibilityLabel={tr('activity.menu.remove')} onPress={() => onMore(entry)} size={20} />
    </View>
  )
})

/** One 9:16 grid cell (reels): progress along the bottom, "watched again" chip at the top end. */
export const GridCell = React.memo(function GridCell({ entry, width, onOpen, onMore }: { entry: ActivityEntry; width: number; onOpen: (e: ActivityEntry) => void; onMore: (e: ActivityEntry) => void }) {
  const t = useTheme()
  const c = t.colors
  const { t: tr, tn } = useActivityText()
  const height = Math.round(width * 16 / 9)
  const uri = entry.available ? entry.content?.thumbUrl : null
  const progress = entry.available && entry.view && entry.content?.durationMs ? Math.min(1, entry.view.watchMs / entry.content.durationMs) : null
  const label = entry.available
    ? [tr('activity.a11y.reel', { author: entry.content?.author?.name ?? '', time: '' }).replace(/,\s*$/, ''), entry.view && entry.view.count > 1 ? tn('activity.watchedTimes', entry.view.count) : null].filter(Boolean).join(', ')
    : tr('activity.unavailable')
  return (
    <Touchable onPress={() => onOpen(entry)} onLongPress={() => onMore(entry)} feedback="dim" accessibilityRole="button" accessibilityLabel={label}
      style={[styles.cell, { width, height, backgroundColor: c.surfaceSunken }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={uri} transition={0} accessibilityIgnoresInvertColors /> : (
        <View style={styles.center}><Icon name={entry.available ? 'reels' : 'eyeOff'} size={22} color={c.textFaint} /></View>
      )}
      {entry.available && entry.view && entry.view.count > 1 ? (
        <View style={[styles.againChip, { backgroundColor: c.scrim }]}>
          <Icon name="refresh" size={10} color={c.textOnAccent} />
          <Text variant="micro" weight="700" color={c.textOnAccent}>{entry.view.count}</Text>
        </View>
      ) : null}
      {progress != null ? (
        <View style={[styles.progressTrack, { backgroundColor: c.scrim }]}>
          <View style={{ width: `${Math.round(progress * 100)}%`, height: 3, backgroundColor: c.accent }} />
        </View>
      ) : null}
    </Touchable>
  )
})

/** Sticky, opaque day header (brief §6.3). */
export const SectionHeader = React.memo(function SectionHeader({ title }: { title: string }) {
  const t = useTheme()
  return (
    <View accessibilityRole="header" style={[styles.header, { backgroundColor: t.colors.bg, paddingHorizontal: t.layout.screenPadding }]}>
      <Text variant="footnote" weight="600" tone="muted" align="ui">{title}</Text>
    </View>
  )
})

/** A skeleton row with the same height and shape as a real one. */
export const SkeletonRowV2 = React.memo(function SkeletonRowV2() {
  const t = useTheme()
  return (
    <View style={[styles.row, { paddingStart: t.layout.screenPadding, paddingEnd: t.layout.screenPadding }]}>
      <Skeleton width={THUMB} height={THUMB} radius={12} />
      <View style={[styles.body, { gap: space.xs2 }]}>
        <Skeleton width="70%" height={14} radius={7} />
        <Skeleton width="45%" height={12} radius={6} />
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ROW_MIN_HEIGHT, gap: space.md, paddingVertical: space.sm },
  searchRow: { minHeight: 64 },
  body: { flex: 1, minWidth: 0, gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minWidth: 0 },
  shrink: { flexShrink: 1 },
  noShrink: { flexShrink: 0 },
  thumb: { borderRadius: 12, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tile: { alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch' },
  iconTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', bottom: -3, end: -3, width: BADGE, height: BADGE, borderRadius: BADGE / 2,
    borderWidth: 2, alignItems: 'center', justifyContent: 'center',
  },
  progressTrack: { position: 'absolute', start: 0, end: 0, bottom: 0, height: 3 },
  header: { height: HEADER_HEIGHT, justifyContent: 'center' },
  cell: { borderRadius: 8, overflow: 'hidden' },
  againChip: {
    position: 'absolute', top: 6, end: 6, flexDirection: 'row', alignItems: 'center', gap: 2,
    paddingHorizontal: 5, paddingVertical: 2, borderRadius: 8,
  },
})
