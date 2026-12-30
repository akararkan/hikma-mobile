/* =========================================================
   MediaDots — THE page dots of a post with several pictures/videos
   (media viewer brief §6). One component, every swipe layout.

   · Drawn from the media COUNT, so they are there at first paint — before
     any picture loads, on slow networks too. Never for a single item.
   · Inside the media, bottom centre, 8 dp up, on a soft dark pill so they
     read on bright photos (white dots ≥ 3:1 against the pill even over a
     white picture). The pill floats over the media: nothing jumps.
   · Up to 5 dots; with more, the window slides with the active item and the
     cut edges shrink (dotWindow) — never 30 dots in a row.
   · `active` should follow the scroll live (pageFromOffset on every scroll
     frame), not only when the swipe settles.
   · Brand: white on navy-black. No yellow.
   · Decorative for screen readers: the pager itself announces "2 of 5".
   ========================================================= */
import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { dotWindow, shouldShowDots, type DotSize } from '@/shared/lib/mediaIndicator'
import { showCounterChip } from '@/shared/lib/mediaLayoutIndicators'
import { useMediaViewerText } from '@/shared/lib/useMediaViewerText'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { Icon } from './Icon'
import { Text } from './Text'
import { Touchable } from './Touchable'

/* Fixed in both schemes, like the other media-overlay roles: the pill sits on the PICTURE, not on the paper. */
const PILL = 'rgba(8,14,22,0.6)'
const ON = '#FFFFFF'
const OFF = 'rgba(255,255,255,0.6)'
const SIZE: Record<DotSize, number> = { full: 6, medium: 4.5, small: 3 }
const ACTIVE = 7

export interface MediaDotsProps {
  count: number
  active: number
  /** Default: absolutely placed at the media's bottom centre. Pass `inline` to lay it out in the flow instead. */
  inline?: boolean
  style?: StyleProp<ViewStyle>
}

export const MediaDots = React.memo(function MediaDots({ count, active, inline, style }: MediaDotsProps) {
  if (!shouldShowDots(count)) return null
  const dots = dotWindow(count, active)
  const pill = (
    <View style={[styles.pill, { backgroundColor: PILL }]}>
      {dots.map(d => {
        const s = d.active ? ACTIVE : SIZE[d.size]
        return <View key={d.index} style={{ width: s, height: s, borderRadius: s / 2, backgroundColor: d.active ? ON : OFF }} />
      })}
    </View>
  )
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[inline ? styles.inline : styles.overlay, style]}
    >
      {pill}
    </View>
  )
})

/** Previous / next buttons at the media's two sides (the dots' companions: a tap skips one item, for people who do not swipe).
 *  Shown only for several items, and each is hidden at its end. `onGo(index)` scrolls the pager to that item. */
export function MediaNavButtons({ count, active, onGo }: { count: number; active: number; onGo: (index: number) => void }) {
  const t = useTheme()
  const mt = useMediaViewerText()
  if (!shouldShowDots(count)) return null
  const rtl = t.dir === 'rtl'
  const cur = Math.min(Math.max(Math.trunc(active) || 0, 0), count - 1)
  const btn = (side: 'start' | 'end', to: number, label: string, icon: 'back' | 'forward') => (
    <Touchable
      onPress={() => onGo(to)}
      feedback="dim"
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={[styles.nav, side === 'start' ? { start: 8 } : { end: 8 }, { backgroundColor: PILL }]}
    >
      <Icon name={icon} size={18} color={ON} />
    </Touchable>
  )
  return (
    <>
      {cur > 0 ? btn('start', cur - 1, mt('mediaViewer.previousItem'), rtl ? 'forward' : 'back') : null}
      {cur < count - 1 ? btn('end', cur + 1, mt('mediaViewer.nextItem'), rtl ? 'back' : 'forward') : null}
    </>
  )
}

/** "2/5" at the media's top end — only for 5 or more items (decision 4). Decorative: the pager announces the position. */
export function MediaCountChip({ count, active, style }: { count: number; active: number; style?: StyleProp<ViewStyle> }) {
  const mt = useMediaViewerText()
  if (!showCounterChip(count)) return null
  const current = Math.min(Math.max(Math.trunc(active) || 0, 0), count - 1) + 1
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.chip, { backgroundColor: PILL }, style]}>
      <Text variant="micro" color={ON} caps={false}>{mt('mediaViewer.countChip', { current, total: count })}</Text>
    </View>
  )
}

/** The small multi-media mark at a tile's top end (grids, collages, profile tiles): "this post has more than one". */
export function MultiMediaBadge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  if (!shouldShowDots(count)) return null
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, { backgroundColor: PILL }, style]}>
      <Icon name="gallery" size={12} color={ON} />
    </View>
  )
}

const styles = StyleSheet.create({
  chip: { position: 'absolute', top: 8, end: 8, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  nav: { position: 'absolute', top: '50%', marginTop: -16, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 8, end: 8, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute', bottom: 8, start: 0, end: 0, alignItems: 'center' },
  inline: { alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, height: 15, borderRadius: 8 },
})
